package com.plink.service;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ContentImportServiceTest {
    private final ContentImportService importer = new ContentImportService();

    @Test
    void parsesArtworkFromJsonLdAsDraft() {
        String html = """
            <html><head>
              <meta property="og:title" content="Autumn Viewing Room">
              <meta property="og:description" content="Selected works">
              <script type="application/ld+json">
                {"@type":"VisualArtwork","name":"Blue Field","creator":{"name":"Jane Artist"},
                 "image":"https://example.com/blue.jpg","description":"Oil on canvas, 2026, 100 x 120 cm"}
              </script>
            </head></html>
            """;

        Map<String, Object> result = importer.fromHtml(html, "https://example.com/viewing-room");
        Map<String, Object> body = castMap(result.get("body"));
        List<Map<String, String>> works = castWorks(body.get("artworks"));

        assertThat(result.get("title")).isEqualTo("Autumn Viewing Room");
        assertThat(body.get("intro")).isEqualTo("Selected works");
        assertThat(works).singleElement().satisfies(work -> {
            assertThat(work.get("artist")).isEqualTo("Jane Artist");
            assertThat(work.get("title")).isEqualTo("Blue Field");
            assertThat(work.get("image")).isEqualTo("https://example.com/blue.jpg");
        });
    }

    /** Structured data often names images by path; each is made absolute, or left out alone. */
    @Test
    void resolvesRelativeImageAddressesAgainstThePage() {
        String html = """
            <html><head><script type="application/ld+json">
              [{"@type":"VisualArtwork","name":"Rooted","image":"/media/w1.jpg"},
               {"@type":"VisualArtwork","name":"Protocol","image":"//cdn.gallery.example/w2.jpg"},
               {"@type":"VisualArtwork","name":"Sibling","image":{"url":"w3.jpg"}},
               {"@type":"VisualArtwork","name":"Inline","image":"data:image/png;base64,AAAA"},
               {"@type":"VisualArtwork","name":"Absolute","image":"http://other.example/w5.jpg"}]
            </script></head></html>
            """;
        List<Map<String, String>> works = castWorks(castMap(
            importer.fromHtml(html, "https://gallery.example/rooms/autumn").get("body")).get("artworks"));
        assertThat(works).extracting(work -> work.get("image")).containsExactly(
            "https://gallery.example/media/w1.jpg", "https://cdn.gallery.example/w2.jpg",
            "https://gallery.example/rooms/w3.jpg", "", "http://other.example/w5.jpg");

        String artlogic = """
            <html><body><script>
              window.pv_data = {"rows":[{"artist":"A","title":"Paper","img_url_medium":"//cdn.artlogic.example/p.jpg"}]};
            </script></body></html>
            """;
        assertThat(castWorks(castMap(importer.fromHtml(artlogic, "https://privateviews.artlogic.net/example")
            .get("body")).get("artworks")).get(0).get("image")).isEqualTo("https://cdn.artlogic.example/p.jpg");
        assertThat(ContentImportService.imageUrl("https://gallery.example/", "javascript:alert(1)")).isEmpty();
    }

    @Test
    void blocksLoopbackUrlBeforeRequestingIt() {
        assertThatThrownBy(() -> importer.fromUrl("http://127.0.0.1/admin"))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
    }

    @Test
    void blocksCarrierGradeNatAndAddressesThatCarryAPrivateOne() throws Exception {
        assertThatThrownBy(() -> importer.fromUrl("http://100.64.0.1/"))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        for (String address : List.of("100.64.0.1", "100.127.255.254", "0.1.2.3", "198.18.0.1", "240.0.0.1",
                "::1", "fd00::1", "64:ff9b::a00:1", "2002:a00:1::", "::a00:1", "169.254.169.254")) {
            assertThat(ContentImportService.isPublic(java.net.InetAddress.getByName(address)))
                .as(address).isFalse();
        }
        for (String address : List.of("8.8.8.8", "100.128.0.1", "2001:4860:4860::8888", "64:ff9b::808:808")) {
            assertThat(ContentImportService.isPublic(java.net.InetAddress.getByName(address)))
                .as(address).isTrue();
        }
    }

    @Test
    void stopsReadingABodyAtTheCap() throws Exception {
        byte[] page = new byte[1025];
        assertThatThrownBy(() -> ContentImportService.readCapped(new java.io.ByteArrayInputStream(page), 1024))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.PAYLOAD_TOO_LARGE));
        assertThat(ContentImportService.readCapped(new java.io.ByteArrayInputStream(new byte[1024]), 1024))
            .hasSize(1024);
    }

    @Test
    void parsesArtlogicEmbeddedCatalogue() {
        String html = """
            <html><head><title>Private View</title></head><body><script>
              window.pv_data = {"private_view_data":{"rows":[{
                "artist":"Stefan Artist","title":"Works on paper","year":"2026",
                "width":"21.40","height":"27.90","img_url_medium":"https://cdn.example/work.jpg",
                "display_price":"USD 5,000","_details_multiline":"<div class='medium'>Oil on paper</div>"
              }]}};
            </script></body></html>
            """;

        Map<String, Object> result = importer.fromHtml(html, "https://privateviews.artlogic.net/example");
        List<Map<String, String>> works = castWorks(castMap(result.get("body")).get("artworks"));

        assertThat(works).singleElement().satisfies(work -> {
            assertThat(work.get("artist")).isEqualTo("Stefan Artist");
            assertThat(work.get("medium")).isEqualTo("Oil on paper");
            assertThat(work.get("price")).isEqualTo("USD 5,000");
            assertThat(work.get("width")).isEqualTo("21.40");
        });
    }

    @Test
    void parsesArtlogicCatalogueWhenRowsAreAtRoot() {
        String html = """
            <html><head><title>KIAF 2026</title></head><body><script>
              window.pv_data = {"private_view_data":{"contentAbove":"Fair preview"},"rows":[{
                "artist":"Etsu Egami","title":"The little Mermaid","year":"2024",
                "width":"62.5","height":"79.5","img_url_medium":"https://cdn.example/mermaid.jpg",
                "display_price":"USD 15,515","_details_multiline":"<div class='medium'>Oil on canvas</div>"
              }]};
            </script></body></html>
            """;

        Map<String, Object> result = importer.fromHtml(html, "https://privateviews.artlogic.net/example");
        List<Map<String, String>> works = castWorks(castMap(result.get("body")).get("artworks"));

        assertThat(works).singleElement().satisfies(work -> {
            assertThat(work.get("artist")).isEqualTo("Etsu Egami");
            assertThat(work.get("title")).isEqualTo("The little Mermaid");
            assertThat(work.get("year")).isEqualTo("2024");
            assertThat(work.get("medium")).isEqualTo("Oil on canvas");
        });
    }

    @Test
    void extractsRealPdfBytesIntoSeparateFieldsAndWarnsAboutDimensionOrder() throws Exception {
        var result = importer.fromPdf(pdfWithLines("Jane Artist", "Landscape", "2026",
            "Oil on canvas", "100 x 70 cm", "USD 500"));
        var works = castWorks(castMap(result.get("body")).get("artworks"));
        assertThat(works).singleElement().satisfies(work -> assertThat(work)
            .containsEntry("artist", "Jane Artist").containsEntry("title", "Landscape")
            .containsEntry("medium", "Oil on canvas").containsEntry("year", "2026")
            .containsEntry("width", "70").containsEntry("height", "100")
            .containsEntry("price", "USD 500"));
        assertThat(result.get("warnings").toString()).contains("세로 × 가로");
    }

    @Test
    void rejectsPdfWithoutTextInsteadOfInventingArtwork() throws Exception {
        var file = pdfWithLines();
        assertThatThrownBy(() -> importer.fromPdf(file))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY));
    }

    @Test
    void rejectsEmptyWrongExtensionAndCorruptUploads() {
        assertThatThrownBy(() -> importer.fromPdf(null))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST));
        for (String name : List.of("wrong.txt", "broken.pdf")) {
            var file = new org.springframework.mock.web.MockMultipartFile("file", name,
                "application/pdf", new byte[]{1, 2, 3});
            assertThatThrownBy(() -> importer.fromPdf(file))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                    e -> assertThat(e.getStatusCode()).isEqualTo(name.endsWith(".pdf")
                        ? HttpStatus.UNPROCESSABLE_ENTITY : HttpStatus.BAD_REQUEST));
        }
    }

    @Test
    void acceptsPdfAtHundredMegabyteLimit() throws Exception {
        var original = pdfWithLines("Artist: Test Artist", "Title: Test Work", "Year: 2026", "Medium: Oil on canvas", "Size: 30 x 40 cm");
        var file = new org.springframework.mock.web.MockMultipartFile("file", "large.pdf",
                "application/pdf", original.getBytes()) {
            @Override public long getSize() { return 100L * 1024 * 1024; }
        };
        assertThat(importer.fromPdf(file)).containsKey("body");
    }

    @Test
    void refusesOversizedPdfBeforeReadingBytes() {
        var file = new org.springframework.mock.web.MockMultipartFile("file", "large.pdf",
                "application/pdf", new byte[]{1}) {
            @Override public long getSize() { return 100L * 1024 * 1024 + 1; }
        };
        assertThatThrownBy(() -> importer.fromPdf(file))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.PAYLOAD_TOO_LARGE));
    }

    @Test
    void rejectsTextPdfWithoutRecognizableCaptions() throws Exception {
        var file = pdfWithLines("Exhibition 2026", "A catalogue introduction without artworks.");
        assertThatThrownBy(() -> importer.fromPdf(file))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                e -> assertThat(e.getStatusCode()).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY));
    }

    private org.springframework.mock.web.MockMultipartFile pdfWithLines(String... lines) throws Exception {
        try (var pdf = new org.apache.pdfbox.pdmodel.PDDocument();
                var bytes = new java.io.ByteArrayOutputStream()) {
            var page = new org.apache.pdfbox.pdmodel.PDPage();
            pdf.addPage(page);
            try (var content = new org.apache.pdfbox.pdmodel.PDPageContentStream(pdf, page)) {
                content.beginText();
                content.setFont(new org.apache.pdfbox.pdmodel.font.PDType1Font(
                    org.apache.pdfbox.pdmodel.font.Standard14Fonts.FontName.HELVETICA), 12);
                content.newLineAtOffset(50, 750);
                content.setLeading(18);
                for (String line : lines) { content.showText(line); content.newLine(); }
                content.endText();
            }
            pdf.save(bytes);
            return new org.springframework.mock.web.MockMultipartFile("file", "catalogue.pdf",
                "application/pdf", bytes.toByteArray());
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> castMap(Object value) {
        return (Map<String, Object>) value;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, String>> castWorks(Object value) {
        return (List<Map<String, String>>) value;
    }
    @Test
    void stopsABodyThatNeverFinishesAtTheDeadline() {
        var trickle = new java.io.InputStream() {
            final java.util.concurrent.CountDownLatch closed = new java.util.concurrent.CountDownLatch(1);
            @Override public int read() throws java.io.IOException {
                try { closed.await(); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
                throw new java.io.IOException("closed");
            }
            @Override public void close() { closed.countDown(); }
        };
        long started = System.nanoTime();
        assertThatThrownBy(() -> ContentImportService.readCapped(trickle, 1024, java.time.Instant.now().plusMillis(200)))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT));
        assertThat(java.time.Duration.ofNanos(System.nanoTime() - started)).isLessThan(java.time.Duration.ofSeconds(5));
        assertThatThrownBy(() -> ContentImportService.readCapped(new java.io.ByteArrayInputStream(new byte[1]), 1024,
                java.time.Instant.now().minusMillis(1)))
            .isInstanceOfSatisfying(ResponseStatusException.class,
                error -> assertThat(error.getStatusCode()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT));
    }

    @Test
    void cutsImportedFieldsToTheirColumnsInsteadOfFailingTheImport() {
        String html = "<html><head><meta property=\"og:title\" content=\"" + "T".repeat(260) + "\">"
            + "<script type=\"application/ld+json\">{\"@type\":\"VisualArtwork\",\"name\":\"" + "N".repeat(700)
            + "\",\"creator\":{\"name\":\"" + "A".repeat(400) + "\"},"
            + "\"offers\":{\"price\":\"" + "9".repeat(400) + "\"}}</script></head></html>";
        Map<String, Object> result = importer.fromHtml(html, "https://example.com/long");
        assertThat((String) result.get("title")).hasSize(200);
        Map<String, String> work = castWorks(castMap(result.get("body")).get("artworks")).get(0);
        assertThat(work.get("title")).hasSize(500);
        assertThat(work.get("artist")).hasSize(300);
        assertThat(work.get("price")).hasSize(300);
        // Neither is a surrogate pair split in two.
        assertThat(ArtworkFields.truncate("a".repeat(199) + "\uD83C\uDFA8", 200)).isEqualTo("a".repeat(199));
    }

    @Test
    void keepsAnOverlongSourceAddressWithinItsColumn() {
        var shortUri = java.net.URI.create("https://example.com/a?b=c");
        assertThat(ContentImportService.sourceRef(shortUri)).isEqualTo("https://example.com/a?b=c");
        var longQuery = java.net.URI.create("https://example.com/viewing-room?token=" + "x".repeat(600));
        assertThat(ContentImportService.sourceRef(longQuery)).isEqualTo("https://example.com/viewing-room");
        var longPath = java.net.URI.create("https://example.com/" + "p".repeat(600));
        assertThat(ContentImportService.sourceRef(longPath)).matches("[0-9a-f]{64}");
        assertThat(ContentSource.webReference(ContentImportService.sourceRef(longPath))).hasSize(64);
    }

    @Test
    void readsThousandsSeparatorsInWebCardSizesAsGrouping() {
        String html = """
            <html><body>
              <article><h3>Wide Field</h3><img src="/a.jpg"><p>2024, Oil on canvas, 1,200 x 800 mm</p></article>
              <article><h3>Small Field</h3><img src="/b.jpg"><p>2023, Ink, 12,5 x 10 cm</p></article>
            </body></html>
            """;
        List<Map<String, String>> works = castWorks(castMap(importer.fromHtml(html, "https://example.com/").get("body")).get("artworks"));
        assertThat(works.get(0)).containsEntry("width", "120").containsEntry("height", "80").containsEntry("unit", "cm");
        assertThat(works.get(1)).containsEntry("width", "12.5").containsEntry("height", "10").containsEntry("unit", "cm");
        assertThat(ArtworkFields.plainNumber("1,200")).isEqualTo("1200");
        assertThat(ArtworkFields.plainNumber("12,500.5")).isEqualTo("12500.5");
        assertThat(ArtworkFields.plainNumber("12,5")).isEqualTo("12.5");
        assertThat(ArtworkFields.plainNumber("1,25")).isEqualTo("1.25");
    }
}
