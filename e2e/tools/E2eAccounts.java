// Creates the stage accounts the browser tests sign in with, if they are not there yet.
// Passwords live in ~/.config/passlink/e2e-<name>.pass (made on first run, mode 600) and are
// never printed. DB settings come from .stage/.env, read here and nowhere else.
//
//   java -cp <postgresql.jar>:<spring-security-crypto.jar>:<commons-logging.jar> e2e/tools/E2eAccounts.java
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.SecureRandom;
import java.sql.*;
import java.util.*;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

public class E2eAccounts {
    record Spec(String name, String email, String display, boolean links, boolean tickets, boolean owner) {}

    public static void main(String[] args) throws Exception {
        Path home = Path.of(System.getProperty("user.home"));
        Map<String, String> env = new HashMap<>();
        for (String line : Files.readAllLines(Path.of(".stage/.env"))) {
            int eq = line.indexOf('=');
            if (eq > 0 && !line.startsWith("#")) env.put(line.substring(0, eq).trim(), line.substring(eq + 1).trim());
        }
        List<Spec> specs = List.of(
            new Spec("org", "taijun+e2e-org@localhost.localdomain", "[E2E] 주최자", true, true, false),
            new Spec("org2", "taijun+e2e-org2@localhost.localdomain", "[E2E] 다른 주최자", true, true, false),
            new Spec("linkonly", "taijun+e2e-linkonly@localhost.localdomain", "[E2E] 링크 전용", true, false, false),
            new Spec("owner", "taijun+e2e-owner@localhost.localdomain", "[E2E] 운영자", true, true, true));
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();
        try (Connection c = DriverManager.getConnection(env.get("DB_URL"), env.get("DB_USERNAME"), env.get("DB_PASSWORD"))) {
            c.createStatement().execute("SET search_path TO stage");
            for (Spec s : specs) {
                Path pass = home.resolve(".config/passlink/e2e-" + s.name + ".pass");
                if (!Files.exists(pass)) {
                    byte[] b = new byte[18]; new SecureRandom().nextBytes(b);
                    Files.writeString(pass, Base64.getUrlEncoder().withoutPadding().encodeToString(b));
                    Files.setPosixFilePermissions(pass, PosixFilePermissions.fromString("rw-------"));
                }
                String password = Files.readString(pass).trim();
                PreparedStatement find = c.prepareStatement("SELECT id FROM admin_account WHERE email = ?");
                find.setString(1, s.email);
                ResultSet rs = find.executeQuery();
                String hash = encoder.encode(password);
                if (rs.next()) {
                    PreparedStatement up = c.prepareStatement("UPDATE admin_account SET password_hash=?, can_links=?, can_tickets=?, "
                        + "is_owner=?, failed_logins=0, locked_until=NULL WHERE id=?");
                    up.setString(1, hash); up.setBoolean(2, s.links); up.setBoolean(3, s.tickets); up.setBoolean(4, s.owner);
                    up.setLong(5, rs.getLong(1)); up.executeUpdate();
                    System.out.println(s.name + ": reset id=" + rs.getLong(1));
                } else {
                    PreparedStatement in = c.prepareStatement("INSERT INTO admin_account (email, password_hash, display_name, "
                        + "can_links, can_tickets, is_owner, slug) VALUES (?,?,?,?,?,?,?)", Statement.RETURN_GENERATED_KEYS);
                    in.setString(1, s.email); in.setString(2, hash); in.setString(3, s.display);
                    in.setBoolean(4, s.links); in.setBoolean(5, s.tickets); in.setBoolean(6, s.owner); in.setString(7, "e2e-" + s.name);
                    in.executeUpdate();
                    ResultSet k = in.getGeneratedKeys(); k.next();
                    System.out.println(s.name + ": created id=" + k.getLong(1));
                }
            }
        }
    }
}
