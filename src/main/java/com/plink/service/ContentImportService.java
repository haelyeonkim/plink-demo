package com.plink.service;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Turns an external page or catalogue into a draft that must still be reviewed. */
@Service
public class ContentImportService {
    private static final int MAX_DOWNLOAD = 8 * 1024 * 1024;
    private static final int MAX_PDF = 100 * 1024 * 1024;
    private static final int MAX_WORKS = 60;
    /** link_content.title and source_ref. */
    private static final int MAX_TITLE = 200;
    private static final int MAX_SOURCE_REF = 500;
    /** Everything a page fetch may take, redirects and body included. */
    static final Duration FETCH_DEADLINE = Duration.ofSeconds(30);
    private static final Duration HEADER_TIMEOUT = Duration.ofSeconds(15);
    /** Closes a body that is still arriving at its deadline; a blocked read has no timeout of its own. */
    private static final ScheduledThreadPoolExecutor DEADLINES = deadlines();
    private static final Pattern YEAR = Pattern.compile("\\b(18|19|20)\\d{2}\\b");
    // Grouped thousands first ("1,200"), so the comma is not taken for a decimal point.
    private static final String NUMBER = "(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:[.,]\\d+)?)";
    private static final Pattern SIZE = Pattern.compile(
        "(?i)(" + NUMBER + ")\\s*[x×]\\s*(" + NUMBER + ")(?:\\s*[x×]\\s*(" + NUMBER + "))?\\s*(cm|mm|in|inch|inches)?");

    private final ObjectMapper mapper = new ObjectMapper();
    private final HttpClient http = HttpClient.newBuilder()
        .connectTimeout(Duration.ofSeconds(8))
        .followRedirects(HttpClient.Redirect.NEVER)
        .build();

    private static ScheduledThreadPoolExecutor deadlines() {
        ScheduledThreadPoolExecutor executor = new ScheduledThreadPoolExecutor(1, task -> {
            Thread thread = new Thread(task, "content-import-deadline");
            thread.setDaemon(true);
            return thread;
        });
        executor.setRemoveOnCancelPolicy(true);
        return executor;
    }

    public Map<String, Object> fromUrl(String rawUrl) {
        URI uri = publicUri(rawUrl);
        byte[] bytes = fetch(uri, 0, Instant.now().plus(FETCH_DEADLINE));
        Map<String, Object> result = fromHtml(new String(bytes, StandardCharsets.UTF_8), uri.toString());
        result.put("sourceType", "URL");
        result.put("sourceRef", sourceRef(uri));
        return result;
    }

    /**
     * The page's address as the content's source, within the column. An address too long
     * for it loses its query first; one still too long is kept as the fingerprint the
     * source field already accepts, rather than failing the whole import.
     */
    static String sourceRef(URI uri) {
        String ref = uri.toString();
        if (ref.length() <= MAX_SOURCE_REF) return ref;
        String bare = uri.getScheme() + "://" + uri.getRawAuthority() + (uri.getRawPath() == null ? "" : uri.getRawPath());
        if (bare.length() <= MAX_SOURCE_REF) return bare;
        try {
            return java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256")
                .digest(ref.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    Map<String, Object> fromHtml(String html, String baseUrl) {
        Document page = Jsoup.parse(html, baseUrl);
        String title = first(page.selectFirst("meta[property=og:title]"), "content");
        if (title.isBlank()) title = page.title();
        String intro = first(page.selectFirst("meta[property=og:description]"), "content");
        if (intro.isBlank()) intro = first(page.selectFirst("meta[name=description]"), "content");

        List<Map<String, String>> works = new ArrayList<>();
        readArtlogic(page, works);
        readJsonLd(page, works);
        if (works.isEmpty()) readCards(page, works);
        if (works.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                "이 페이지에서 작품을 구분하지 못했어요. 직접 작성하거나 PDF를 사용해 주세요.");
        }
        for (Map<String, String> work : works) work.put("image", imageUrl(baseUrl, work.get("image")));
        return result(title, intro, works, List.of(
            "웹페이지 구조에 따라 일부 항목이 빠질 수 있어요. 가져온 작품 정보를 확인해 주세요."));
    }

    public Map<String, Object> fromPdf(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "PDF 파일을 선택해 주세요.");
        }
        if (file.getSize() > MAX_PDF) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "PDF는 100MB까지 올릴 수 있어요.");
        }
        String name = file.getOriginalFilename() == null ? "" : file.getOriginalFilename();
        if (!name.toLowerCase(Locale.ROOT).endsWith(".pdf")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "PDF 파일만 가져올 수 있어요.");
        }
        try (PDDocument pdf = Loader.loadPDF(file.getBytes())) {
            PdfTextDocument document = PdfTextDocument.extract(pdf);
            if (document.text().isBlank()) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "이 PDF에서 텍스트를 읽을 수 없습니다. 스캔본이나 이미지로 구성된 PDF일 수 있습니다. 텍스트를 선택할 수 있는 PDF로 다시 업로드하거나 관리자에게 문의해 주세요.");
            }
            List<Map<String, String>> parsed = new PdfArtworkParser().parse(document);
            List<Map<String, String>> works = parsed.stream().limit(MAX_WORKS).toList();
            if (works.isEmpty()) {
                throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "PDF에서 작품 단위를 구분하지 못했어요.");
            }
            String title = name.replaceFirst("(?i)\\.pdf$", "").replace('_', ' ').trim();
            List<String> warnings = new ArrayList<>(List.of(
                "PDF에서는 텍스트만 가져옵니다. 이미지와 누락된 작품·정보를 검토해 주세요.",
                "규격은 세로 × 가로 × 깊이 순서로 해석합니다. 원본의 표기 순서를 확인해 주세요.",
                "가변크기·프레임·에디션 정보는 설명에 보관합니다. 작가 약력은 자동 배정하지 않습니다."));
            if (parsed.size() > MAX_WORKS) warnings.add("작품은 60점까지 가져옵니다. 나머지는 나누어 등록해 주세요.");
            Map<String, Object> result = result(title, "", works, warnings);
            result.put("sourceType", "PDF");
            result.put("sourceRef", safeFilename(name));
            return result;
        } catch (ResponseStatusException known) {
            throw known;
        } catch (IOException unreadable) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "PDF를 읽지 못했어요.");
        }
    }

    private byte[] fetch(URI uri, int redirects, Instant deadline) {
        if (redirects > 3) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "리디렉션이 너무 많아요.");
        assertPublicHost(uri);
        Duration left = Duration.between(Instant.now(), deadline);
        if (left.isNegative() || left.isZero()) throw timedOut();
        HttpRequest request = HttpRequest.newBuilder(uri).timeout(left.compareTo(HEADER_TIMEOUT) < 0 ? left : HEADER_TIMEOUT)
            .header("User-Agent", "P-Link Content Importer/1.0")
            .header("Accept", "text/html,application/xhtml+xml")
            .GET().build();
        // The body arrives as a stream and is read only up to the cap: a page that never
        // ends must not be held in memory before its size is known.
        HttpResponse<InputStream> response = null;
        try {
            response = http.send(request, HttpResponse.BodyHandlers.ofInputStream());
            if (response.statusCode() >= 300 && response.statusCode() < 400) {
                String location = response.headers().firstValue("location")
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_GATEWAY, "이동할 주소가 없어요."));
                // Every hop is checked again: a public page may redirect to an internal one.
                return fetch(publicUri(uri.resolve(location).toString()), redirects + 1, deadline);
            }
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                    "웹페이지가 " + response.statusCode() + " 응답을 보냈어요.");
            }
            if (response.headers().firstValueAsLong("content-length").orElse(0) > MAX_DOWNLOAD) {
                throw tooLarge();
            }
            return readCapped(response.body(), MAX_DOWNLOAD, deadline);
        } catch (ResponseStatusException known) {
            throw known;
        } catch (java.net.http.HttpTimeoutException slow) {
            throw timedOut();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "웹페이지 가져오기가 중단됐어요.");
        } catch (IOException failed) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "웹페이지에 연결하지 못했어요.");
        } finally {
            // Closing abandons whatever the server is still sending.
            if (response != null) {
                try { response.body().close(); } catch (IOException ignored) { /* Already gone. */ }
            }
        }
    }

    private static ResponseStatusException tooLarge() {
        return new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "웹페이지가 너무 큽니다.");
    }

    private static ResponseStatusException timedOut() {
        return new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT, "웹페이지가 제때 응답하지 않았어요.");
    }

    /** Reads at most {@code cap} bytes, and refuses the body rather than truncate it. */
    static byte[] readCapped(InputStream body, int cap) throws IOException {
        byte[] bytes = body.readNBytes(cap + 1);
        if (bytes.length > cap) throw tooLarge();
        return bytes;
    }

    /**
     * As {@link #readCapped(InputStream, int)}, but done by {@code deadline}: a server that
     * trickles a byte at a time is cut off there, by closing the stream under the read.
     */
    static byte[] readCapped(InputStream body, int cap, Instant deadline) throws IOException {
        long left = Duration.between(Instant.now(), deadline).toMillis();
        if (left <= 0) throw timedOut();
        AtomicBoolean expired = new AtomicBoolean();
        ScheduledFuture<?> stop = DEADLINES.schedule(() -> {
            expired.set(true);
            try { body.close(); } catch (IOException ignored) { /* Already gone. */ }
        }, left, TimeUnit.MILLISECONDS);
        try {
            byte[] bytes = readCapped(body, cap);
            if (expired.get()) throw timedOut();
            return bytes;
        } catch (IOException | RuntimeException failed) {
            if (expired.get() && !(failed instanceof ResponseStatusException)) throw timedOut();
            throw failed;
        } finally {
            stop.cancel(false);
        }
    }

    private URI publicUri(String value) {
        try {
            URI uri = URI.create(value == null ? "" : value.trim());
            if (!("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme()))
                    || uri.getHost() == null || uri.getUserInfo() != null) {
                throw new IllegalArgumentException();
            }
            return uri;
        } catch (IllegalArgumentException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "http 또는 https 웹 주소를 입력해 주세요.");
        }
    }

    /**
     * Prevent the importer from becoming a way to read services inside the server.
     *
     * <p>The connection resolves the name again, so a name that answers with a public
     * address here and a private one there (DNS rebinding) is the remaining gap. The
     * JVM's own lookup cache narrows it - it keeps an answer for 30 seconds regardless of
     * the record's TTL, and the request follows this check within milliseconds - but a
     * strict pin would need a client that takes a resolver, which the JDK's does not.
     */
    private void assertPublicHost(URI uri) {
        try {
            for (InetAddress address : InetAddress.getAllByName(uri.getHost())) {
                if (!isPublic(address)) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "공개 웹페이지만 가져올 수 있어요.");
                }
            }
        } catch (ResponseStatusException known) {
            throw known;
        } catch (IOException unresolved) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "웹 주소를 찾을 수 없어요.");
        }
    }

    /** Whether an address is somewhere on the internet rather than near this server. */
    static boolean isPublic(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isLinkLocalAddress()
                || address.isSiteLocalAddress() || address.isMulticastAddress()) {
            return false;
        }
        byte[] raw = address.getAddress();
        if (address instanceof Inet4Address) return isPublicV4(raw);
        // fc00::/7, unique local.
        if ((raw[0] & 0xfe) == 0xfc) return false;
        // Forms that carry an IPv4 address inside: NAT64 (64:ff9b::/96), 6to4 (2002::/16)
        // and the deprecated IPv4-compatible ::a.b.c.d. Each is judged by what it carries.
        if (raw[0] == 0x00 && raw[1] == 0x64 && (raw[2] & 0xff) == 0xff && (raw[3] & 0xff) == 0x9b
                && allZero(raw, 4, 12)) {
            return isPublicFull(java.util.Arrays.copyOfRange(raw, 12, 16));
        }
        if (raw[0] == 0x20 && raw[1] == 0x02) return isPublicFull(java.util.Arrays.copyOfRange(raw, 2, 6));
        if (allZero(raw, 0, 12)) return false;
        return true;
    }

    private static boolean isPublicFull(byte[] v4) {
        try {
            return isPublic(InetAddress.getByAddress(v4));
        } catch (java.net.UnknownHostException impossible) {
            return false;
        }
    }

    private static boolean isPublicV4(byte[] raw) {
        int a = raw[0] & 0xff, b = raw[1] & 0xff, c = raw[2] & 0xff;
        if (a == 0) return false;                               // 0.0.0.0/8, "this network"
        if (a == 100 && (b & 0xc0) == 64) return false;         // 100.64.0.0/10, carrier-grade NAT
        if (a == 192 && b == 0 && c == 0) return false;         // 192.0.0.0/24, protocol assignments
        if (a == 198 && (b & 0xfe) == 18) return false;         // 198.18.0.0/15, benchmarking
        if (a >= 240) return false;                             // 240.0.0.0/4 and broadcast
        return true;
    }

    private static boolean allZero(byte[] raw, int from, int to) {
        for (int i = from; i < to; i++) if (raw[i] != 0) return false;
        return true;
    }

    private void readJsonLd(Document page, List<Map<String, String>> works) {
        for (Element script : page.select("script[type=application/ld+json]")) {
            try { collectJson(mapper.readValue(script.data(), Object.class), works); }
            catch (RuntimeException ignored) { /* Another script or DOM cards may still work. */ }
        }
    }

    /** Artlogic private views expose their catalogue as JSON in window.pv_data. */
    @SuppressWarnings("unchecked")
    private void readArtlogic(Document page, List<Map<String, String>> works) {
        for (Element script : page.select("script:not([src])")) {
            String data = script.data().trim();
            int assignment = data.indexOf("window.pv_data");
            if (assignment < 0) continue;
            int start = data.indexOf('{', assignment);
            int end = data.lastIndexOf('}');
            if (start < 0 || end <= start) continue;
            try {
                Map<String, Object> root = mapper.readValue(data.substring(start, end + 1), Map.class);
                Object rowsValue = root.get("rows");
                if (!(rowsValue instanceof List<?>)) {
                    Object privateData = root.get("private_view_data");
                    rowsValue = privateData instanceof Map<?, ?> pv ? pv.get("rows") : null;
                }
                if (!(rowsValue instanceof List<?> rows)) continue;
                for (Object value : rows) {
                    if (!(value instanceof Map<?, ?> row)) continue;
                    Map<String, String> work = emptyWork();
                    work.put("artist", text(row.get("artist")));
                    work.put("title", text(row.get("title")));
                    work.put("year", text(row.get("year")));
                    work.put("width", text(row.get("width")));
                    work.put("height", text(row.get("height")));
                    work.put("depth", text(row.get("depth")));
                    work.put("description", text(row.get("description")));
                    work.put("price", text(row.get("display_price")));
                    work.put("image", text(row.get("img_url_medium")));
                    String details = text(row.get("_details_multiline"));
                    if (!details.isBlank()) {
                        Document detail = Jsoup.parseBodyFragment(details);
                        work.put("medium", clean(textOf(detail.selectFirst(".medium"))));
                    }
                    addUnique(works, work);
                    if (works.size() >= MAX_WORKS) return;
                }
            } catch (RuntimeException ignored) {
                // Other structured data and rendered cards remain available as fallbacks.
            }
        }
    }

    @SuppressWarnings("unchecked")
    private void collectJson(Object node, List<Map<String, String>> works) {
        if (node instanceof List<?> list) {
            for (Object child : list) collectJson(child, works);
            return;
        }
        if (!(node instanceof Map<?, ?> raw)) return;
        Map<String, Object> map = (Map<String, Object>) raw;
        Object graph = map.get("@graph");
        if (graph != null) collectJson(graph, works);
        String type = text(map.get("@type")).toLowerCase(Locale.ROOT);
        boolean artwork = type.contains("visualartwork") || type.contains("product")
            || type.contains("creativework");
        if (artwork && !text(map.get("name")).isBlank()) {
            Map<String, String> work = emptyWork();
            work.put("title", text(map.get("name")));
            work.put("artist", nestedName(map.get("creator"), map.get("brand")));
            work.put("description", text(map.get("description")));
            work.put("image", image(map.get("image")));
            work.put("price", offer(map.get("offers")));
            addUnique(works, work);
        }
        Object items = map.get("itemListElement");
        if (items != null) collectJson(items, works);
        Object item = map.get("item");
        if (item != null) collectJson(item, works);
    }

    private void readCards(Document page, List<Map<String, String>> works) {
        String selectors = "figure, article, [class*=artwork], [class*=art-work], [class*=work-item], "
            + "[class*=product-item], [class*=viewing-room-item]";
        Set<Element> cards = new LinkedHashSet<>(page.select(selectors));
        for (Element card : cards) {
            if (works.size() >= MAX_WORKS) break;
            Element heading = card.selectFirst("h1, h2, h3, h4, [class*=title]");
            Element image = card.selectFirst("img");
            if (heading == null || image == null) continue;
            String headingText = clean(heading.text());
            if (headingText.length() < 2 || headingText.length() > 240) continue;
            Map<String, String> work = emptyWork();
            work.put("title", headingText);
            work.put("image", image.hasAttr("data-src") ? image.absUrl("data-src") : image.absUrl("src"));
            String all = clean(card.text());
            String artist = clean(textOf(card.selectFirst("[class*=artist], [class*=maker], [class*=author]")));
            work.put("artist", artist);
            fillDetails(work, all);
            addUnique(works, work);
        }
    }

    private void fillDetails(Map<String, String> work, String value) {
        Matcher year = YEAR.matcher(value);
        if (year.find()) work.put("year", year.group());
        Matcher size = SIZE.matcher(value);
        if (size.find()) {
            String unit = size.group(4) == null ? "cm" : size.group(4).toLowerCase(Locale.ROOT);
            work.put("width", dimension(size.group(1), unit));
            work.put("height", dimension(size.group(2), unit));
            work.put("depth", dimension(size.group(3), unit));
            work.put("unit", unit.startsWith("in") ? "inch" : "cm");
        }
    }

    /** Millimetres are kept as centimetres, the unit the editor offers next to inches. */
    private static String dimension(String value, String unit) {
        if (value == null) return "";
        String plain = ArtworkFields.plainNumber(value);
        if (!unit.equals("mm")) return plain;
        return new java.math.BigDecimal(plain).movePointLeft(1).stripTrailingZeros().toPlainString();
    }

    private Map<String, Object> result(String title, String intro, List<Map<String, String>> works,
            List<String> warnings) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("intro", intro);
        body.put("columns", "2");
        body.put("artworks", works.stream().map(ArtworkFields::fitted).toList());
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("title", title == null || title.isBlank() ? "가져온 콘텐츠" : ArtworkFields.truncate(clean(title), MAX_TITLE));
        result.put("body", body);
        result.put("artworkCount", works.size());
        result.put("warnings", warnings);
        return result;
    }

    private static Map<String, String> emptyWork() {
        Map<String, String> work = new LinkedHashMap<>();
        for (String key : List.of("image", "artist", "title", "year", "medium", "width", "height",
                "depth", "unit", "description", "price")) work.put(key, key.equals("unit") ? "cm" : "");
        return work;
    }

    private static void addUnique(List<Map<String, String>> works, Map<String, String> work) {
        if (works.size() >= MAX_WORKS || work.get("title").isBlank()) return;
        boolean exists = works.stream().anyMatch(row -> row.get("title").equalsIgnoreCase(work.get("title"))
            && row.get("artist").equalsIgnoreCase(work.get("artist")));
        if (!exists) works.add(work);
    }

    private static String nestedName(Object first, Object second) {
        String value = objectName(first);
        return value.isBlank() ? objectName(second) : value;
    }

    private static String objectName(Object value) {
        if (value instanceof Map<?, ?> map) return text(map.get("name"));
        if (value instanceof List<?> list && !list.isEmpty()) return objectName(list.get(0));
        return text(value);
    }

    private static String image(Object value) {
        if (value instanceof List<?> list && !list.isEmpty()) return image(list.get(0));
        if (value instanceof Map<?, ?> map) return text(map.get("url"));
        return text(value);
    }

    /**
     * An image address as the page wrote it, made absolute against the page (structured
     * data often says "/media/w1.jpg" or "//cdn.example/w1.jpg"). Anything that is still
     * not an HTTP(S) address - a data: URI, an unreadable value - is left out, so that one
     * work goes without its image rather than the whole import failing.
     */
    static String imageUrl(String baseUrl, String value) {
        if (value == null || value.isBlank()) return "";
        String resolved = org.jsoup.internal.StringUtil.resolve(baseUrl == null ? "" : baseUrl, value.trim());
        return resolved.matches("(?i)^https?://.+") ? resolved : "";
    }

    private static String offer(Object value) {
        if (value instanceof List<?> list && !list.isEmpty()) return offer(list.get(0));
        if (!(value instanceof Map<?, ?> map)) return "";
        String price = text(map.get("price"));
        String currency = text(map.get("priceCurrency"));
        return price.isBlank() ? "" : (currency.isBlank() ? price : currency + " " + price);
    }

    private static String first(Element element, String attribute) {
        return element == null ? "" : clean(element.attr(attribute));
    }

    private static String textOf(Element element) { return element == null ? "" : element.text(); }
    private static String text(Object value) { return value == null ? "" : clean(value.toString()); }
    private static String clean(String value) { return value == null ? "" : value.replaceAll("\\s+", " ").trim(); }

    private static String safeFilename(String value) {
        String name = value == null ? "" : value.replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1).trim();
        return name.length() > 255 ? name.substring(name.length() - 255) : name;
    }

}
