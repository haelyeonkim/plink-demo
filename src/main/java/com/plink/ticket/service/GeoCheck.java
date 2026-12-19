package com.plink.ticket.service;

import com.plink.ticket.model.EventSession;

/**
 * Coarse location binding for presentation grants. It exists to kill the "open the QR at
 * home and send it over" path, not to prove anyone's position: indoor GPS is far too
 * noisy for that, which is why a poor fix counts as unknown rather than as a failure and
 * why the default mode records instead of refusing. Under ENFORCE, though, unknown is not
 * let through: a holder who only had to refuse the location prompt to open the code at
 * home would make the mode pointless, so there no usable position means no code.
 */
public final class GeoCheck {
    /** Beyond this accuracy the reading says nothing useful about a 300 m radius. */
    static final double USELESS_ACCURACY_METERS = 500;

    public static class Result {
        public final Boolean ok;
        public final Double distanceMeters;
        public final String note;
        Result(Boolean ok, Double distanceMeters, String note) {
            this.ok = ok;
            this.distanceMeters = distanceMeters;
            this.note = note;
        }
    }

    private GeoCheck() {}

    /** Whether a reading would be looked at at all: a mode other than OFF, and a venue to measure from. */
    public static boolean active(EventSession session) {
        return session.geoMode != null && !"OFF".equals(session.geoMode)
            && session.venueLat != null && session.venueLon != null;
    }

    /** The refusal for a holder too far from the venue. */
    public static final String TOO_FAR = "공연장 근처에서만 입장 코드를 열 수 있어요.";
    /** The refusal for a holder whose phone gave no position, or one too rough to judge. */
    public static final String NO_POSITION =
        "위치를 확인하지 못해 입장 코드를 열 수 없어요. 브라우저의 위치 권한을 켜고 공연장 근처에서 다시 시도해 주세요.";

    /**
     * Refuses to open a code where the event enforces its venue and the reading does not
     * place the holder within it: too far, or no usable position at all (denied, timed out,
     * or accurate to worse than {@link #USELESS_ACCURACY_METERS}). ADVISE and OFF only
     * record; an ENFORCE event with no venue to measure from checks nothing.
     */
    public static void enforce(EventSession session, Result geo) {
        if (!"ENFORCE".equals(session.geoMode) || !active(session)) return;
        if (Boolean.TRUE.equals(geo.ok)) return;
        throw new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.FORBIDDEN, geo.ok == null ? NO_POSITION : TOO_FAR);
    }

    public static Result evaluate(EventSession session, Double lat, Double lon, Double accuracy) {
        if (!active(session)) {
            return new Result(null, null, null);
        }
        if (lat == null || lon == null) {
            return new Result(null, null, "위치 정보 없음");
        }
        if (accuracy != null && accuracy > USELESS_ACCURACY_METERS) {
            return new Result(null, null, "위치 정확도 부족");
        }
        double distance = haversineMeters(session.venueLat, session.venueLon, lat, lon);
        boolean within = distance <= session.geoRadiusMeters;
        return new Result(within, distance, within ? null : "공연장 반경 밖");
    }

    public static double haversineMeters(double lat1, double lon1, double lat2, double lon2) {
        double earthRadius = 6_371_000;
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
            + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
            * Math.sin(dLon / 2) * Math.sin(dLon / 2);
        return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }
}
