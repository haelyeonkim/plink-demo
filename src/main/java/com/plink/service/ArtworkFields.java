package com.plink.service;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Shared validation for authored and legacy artwork documents. */
public final class ArtworkFields {
    private ArtworkFields() {}

    /**
     * The artwork table's column widths, for the fields kept in a bounded column. An
     * author is told when a field does not fit; an import is cut to fit instead, since
     * nobody typed it and one long caption should not lose the whole catalogue.
     */
    public static final Map<String, Integer> LIMITS = Map.of("title", 500, "artist", 300, "year", 100,
        "width", 100, "height", 100, "depth", 100, "unit", 20, "price", 300);

    /** A thousands-grouped number: 1,200 or 12,500.5 - a comma followed by exactly three digits. */
    private static final java.util.regex.Pattern GROUPED = java.util.regex.Pattern.compile("\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?");

    @SuppressWarnings("unchecked")
    public static List<Map<String, String>> artworkRows(Object body) {
        if (!(body instanceof Map<?, ?> map) || !(map.get("artworks") instanceof List<?> values)) {
            return List.of();
        }
        if (values.size() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "작품은 콘텐츠당 200개까지 저장할 수 있어요.");
        }
        List<Map<String, String>> result = new ArrayList<>();
        for (Object value : values) {
            if (!(value instanceof Map<?, ?> fields)) continue;
            Map<String, String> row = new LinkedHashMap<>();
            for (String key : List.of("image", "artist", "title", "year", "medium", "width",
                    "height", "depth", "unit", "description", "price", "artworkId")) {
                Object field = fields.get(key);
                row.put(key, field == null ? "" : field.toString());
            }
            for (var limit : LIMITS.entrySet()) {
                if (row.get(limit.getKey()).trim().length() > limit.getValue()) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "작품 정보가 너무 길어요. 작품명은 500자, 작가·가격은 300자, 연도·크기는 100자까지 입력해 주세요.");
                }
            }
            Object saleStatus = fields.get("saleStatus");
            if (saleStatus != null && !saleStatus.equals("")
                    && !saleStatus.equals("hold") && !saleStatus.equals("sold")) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "판매 상태를 확인해 주세요.");
            }
            row.putAll(ArtworkPrice.read(fields).fields());
            row.put("saleStatus", saleStatus == null ? "" : saleStatus.toString());
            result.add(row);
        }
        return result;
    }

    /** An imported work, each bounded field cut to its column. */
    static Map<String, String> fitted(Map<String, String> work) {
        Map<String, String> result = new LinkedHashMap<>(work);
        for (var limit : LIMITS.entrySet()) {
            String value = result.get(limit.getKey());
            if (value != null) result.put(limit.getKey(), truncate(value.trim(), limit.getValue()));
        }
        return result;
    }

    /** At most {@code max} characters, never splitting a surrogate pair. */
    public static String truncate(String value, int max) {
        if (value == null || value.length() <= max) return value;
        int end = Character.isHighSurrogate(value.charAt(max - 1)) ? max - 1 : max;
        return value.substring(0, end).trim();
    }

    /**
     * A dimension as written in a caption, made plain: "1,200" is twelve hundred, while a
     * European decimal comma ("12,5") stays a decimal. A comma followed by exactly three
     * digits is read as grouping, which is how catalogues write millimetres.
     */
    static String plainNumber(String value) {
        if (value == null) return null;
        if (GROUPED.matcher(value).matches()) return value.replace(",", "");
        return value.replace(',', '.');
    }
}
