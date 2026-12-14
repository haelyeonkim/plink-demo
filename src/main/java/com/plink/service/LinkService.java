package com.plink.service;

import com.plink.model.LinkRecipient;
import com.plink.model.LinkView;
import com.plink.model.ProtectedLink;
import com.plink.repository.LinkRecipientRepository;
import com.plink.repository.LinkRepository;
import com.plink.repository.LinkViewRepository;
import com.plink.ticket.config.TicketProperties;
import com.plink.ticket.service.EmailSender;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;
import java.sql.Timestamp;
import java.util.List;
import java.util.Optional;

@Service
public class LinkService {
    private static final String CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final LinkRepository linkRepository;
    private final LinkViewRepository linkViewRepository;
    private final LinkRecipientRepository recipients;
    private final EmailSender mail;
    private final PasswordEncoder encoder;
    private final TicketProperties properties;
    private final com.plink.repository.LinkInvitationRepository invitations;

    public LinkService(LinkRepository linkRepository, LinkViewRepository linkViewRepository,
            LinkRecipientRepository recipients, EmailSender mail, PasswordEncoder encoder,
            TicketProperties properties, com.plink.repository.LinkInvitationRepository invitations) {
        this.linkRepository = linkRepository;
        this.linkViewRepository = linkViewRepository;
        this.recipients = recipients;
        this.mail = mail;
        this.encoder = encoder;
        this.properties = properties;
        this.invitations = invitations;
    }

    public List<ProtectedLink> getAllLinks(String ownerSub) {
        return linkRepository.findAll(ownerSub);
    }

    public Optional<ProtectedLink> getLink(Long id) {
        return linkRepository.findById(id);
    }

    public Optional<ProtectedLink> getLinkByShortCode(String shortCode) {
        return linkRepository.findByShortCode(shortCode);
    }

    public ProtectedLink createLink(String originalUrl, String title, String password,
                                     Timestamp expiresAt, String recipientNames, int maxViews, String ownerSub) {
        return createLink(originalUrl, null, title, password, expiresAt, recipientNames, maxViews, ownerSub);
    }

    public ProtectedLink createLink(String originalUrl, Long contentId, String title, String password,
                                     Timestamp expiresAt, String recipientNames, int maxViews, String ownerSub) {
        ProtectedLink link = new ProtectedLink();
        link.setShortCode(generateShortCode());
        link.setOwnerSub(ownerSub);
        link.setOriginalUrl(originalUrl);
        link.setContentId(contentId);
        link.setTitle(title);
        link.setPasswordHash(password != null && !password.isEmpty() ? hashPassword(password) : null);
        link.setExpiresAt(expiresAt);
        link.setRecipientNames(recipientNames);
        link.setMaxViews(maxViews);
        return linkRepository.save(link);
    }

    /** Where a link opens: a URL somewhere else, or a document held here. */
    public record Destination(String originalUrl, Long contentId) {}

    /**
     * Updates what the document is, how long it stays open and, when given, where it
     * leads - all of it or none of it. The caller validates every field first; this
     * only writes, in one transaction, so a refusal never leaves half an edit behind.
     *
     * @param password null leaves the current one alone, an empty string removes it,
     *     anything else replaces it - three different intentions that one nullable
     *     field cannot otherwise tell apart.
     * @param destination null leaves the destination as it is
     */
    @Transactional
    public ProtectedLink updateSettings(long id, String title, Timestamp expiresAt, int maxViews,
            String password, Destination destination) {
        ProtectedLink link = linkRepository.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "링크를 찾을 수 없어요."));
        linkRepository.updateSettings(link.getId(),
            title == null || title.isBlank() ? null : title.trim(),
            expiresAt, Math.max(0, maxViews));
        if (password != null) {
            linkRepository.updatePassword(link.getId(),
                password.isEmpty() ? null : hashPassword(password));
        }
        // Recipients keep their own addresses either way.
        if (destination != null) {
            linkRepository.updateDestination(id, destination.originalUrl(), destination.contentId());
        }
        return linkRepository.findById(id).orElseThrow();
    }

    public boolean passwordMatches(ProtectedLink link, String password) {
        if (!link.hasPassword()) return true;
        if (password == null) return false;
        String stored = link.getPasswordHash();
        if (BCRYPT.matcher(stored).matches()) return encoder.matches(password, stored);
        // Links made before BCrypt kept String.hashCode(), which is trivially reversible
        // and collides on purpose-built inputs. It is still honoured once, so nobody has
        // to resend a password, and replaced by a real hash the moment it is proven.
        if (!java.security.MessageDigest.isEqual(
                stored.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                String.valueOf(password.hashCode()).getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
            return false;
        }
        linkRepository.updatePassword(link.getId(), hashPassword(password));
        return true;
    }

    public List<LinkView> getViews(Long linkId) {
        return linkViewRepository.findByLinkId(linkId);
    }

    public void deleteLink(Long id) {
        linkRepository.deleteById(id);
    }

    // ---- Recipients: one address per person, issued under the link ----

    public Optional<LinkRecipient> recipientByCode(String code) {
        return recipients.findByCode(code);
    }

    public List<LinkRecipient> recipients(long linkId) {
        return recipients.findByLink(linkId);
    }

    public LinkRecipient requireRecipient(long linkId, long recipientId) {
        LinkRecipient recipient = recipients.findById(recipientId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "수신자를 찾을 수 없어요."));
        if (recipient.linkId != linkId) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "수신자를 찾을 수 없어요.");
        }
        return recipient;
    }

    /**
     * Issues one more address for this link, to one person. Nothing is sent; the
     * operator delivers it. The email is the identity their passkey binds to, which is
     * what makes one person's passkey work across their links and tickets alike.
     */
    public LinkRecipient issue(long linkId, String email, String label) {
        String address = email == null ? "" : email.trim().toLowerCase(java.util.Locale.ROOT);
        if (address.isEmpty() || address.length() > 255
                || address.indexOf('@') < 1 || address.indexOf('@') != address.lastIndexOf('@')
                || address.endsWith("@") || address.contains(" ")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수신자 이메일을 입력해 주세요.");
        }
        // An expired link opens for nobody: an address issued on it would reach a dead end.
        if (linkRepository.findById(linkId).map(ProtectedLink::isExpired).orElse(false)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "만료된 링크에는 발급할 수 없어요. 링크 설정에서 만료일을 늘린 뒤 발급해 주세요.");
        }
        String trimmed = label == null ? null : label.trim();
        if (trimmed != null && trimmed.length() > 255) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "수신자 메모는 255자 이내로 입력해 주세요.");
        }
        long id = recipients.insert(linkId, generateShortCode(), address,
            trimmed == null || trimmed.isEmpty() ? null : trimmed);
        return recipients.findById(id).orElseThrow();
    }

    /**
     * Mails one recipient the address issued to them.
     *
     * @return true when the relay accepted it; false leaves the operator to deliver the
     *     address by hand, which is exactly what the console then says.
     */
    public boolean notifyRecipient(ProtectedLink link, LinkRecipient recipient, String url) {
        String title = link.getTitle() == null || link.getTitle().isBlank()
            ? "보호 링크" : link.getTitle();
        StringBuilder body = new StringBuilder();
        // A link not yet saved has no invitation to carry.
        java.util.Optional<com.plink.model.LinkInvitation> invitation = link.getId() == null
            ? java.util.Optional.empty() : invitations.findByLink(link.getId());
        if (invitation.isPresent()) {
            com.plink.model.LinkInvitation event = invitation.get();
            body.append("[").append(event.eventTitle).append("]에 초대합니다.\n");
            if (event.startsAt != null) body.append("일시: ").append(properties.mailTime(event.startsAt.toInstant())).append("\n");
            if (event.duration != null) body.append("진행 시간: ").append(event.duration).append("\n");
            if (event.place != null) {
                body.append("장소: ").append(event.place).append("\n");
                body.append("지도: https://map.naver.com/p/search/")
                    .append(java.net.URLEncoder.encode(event.place, java.nio.charset.StandardCharsets.UTF_8).replace("+", "%20"))
                    .append("\n");
            }
            if (event.fee != null) body.append("요금: ").append(event.fee).append("\n");
            if (event.admissionLabel() != null) body.append("참가 방식: ").append(event.admissionLabel()).append("\n");
            if (event.capacity != null) body.append("정원: ").append(event.capacity).append("명\n");
            if (event.message != null) body.append("\n").append(event.message).append("\n");
            if (!event.noticeList().isEmpty()) {
                body.append("\n안내 사항\n");
                for (String line : event.noticeList()) body.append("- ").append(line).append("\n");
            }
            body.append("\n아래 주소를 열고 본인 확인을 마치면 자료를 보고 참석 여부를 알려 주실 수 있어요.");
            if (event.replyBy != null) {
                body.append("\n응답 마감: ").append(properties.mailTime(event.replyBy.toInstant()));
            }
            body.append("\n\n").append(url);
            if (event.contact != null) body.append("\n\n문의: ").append(event.contact);
        } else {
            body.append("아래 주소를 휴대폰에서 열고 본인 확인을 마치면 문서가 열립니다.\n\n").append(url);
        }
        body.append("\n\n이 주소는 회원님에게만 발급된 것이라 다른 사람에게 전달해도 열리지 않습니다.");
        if (link.hasPassword()) {
            body.append("\n비밀번호는 보낸 사람에게 따로 전달받아 주세요.");
        }
        if (link.getExpiresAt() != null) {
            // On the venue's clock: the server's own zone may be UTC, nine hours behind what was set.
            body.append("\n").append(properties.mailTime(link.getExpiresAt().toInstant())).append("까지 열 수 있어요.");
        }
        String subject = invitation.isPresent()
            ? "[" + invitation.get().eventTitle + "] 초대장이 도착했어요" : "[" + title + "] 보호 링크가 도착했어요";
        return mail.send(recipient.email, subject, body.toString());
    }

    /** Whether a relay is configured at all, for the settings screen. */
    /** Records that this recipient opened their address, once. */
    public void recordOpen(long linkId, long recipientId) {
        linkViewRepository.saveInitialOpen(linkId, recipientId);
    }

    public boolean mailConfigured() { return mail.configured(); }

    public String mailFrom() { return mail.from(); }

    public boolean sendTestMail(String to) {
        return mail.send(to, "[패스링크] 메일 설정 테스트",
            "이 메일이 보이면 패스링크의 발송 설정이 정상입니다.\n\n"
            + "받는 사람에게 나가는 주소·입장권 안내도 같은 경로로 전달됩니다.");
    }

    /**
     * Switches one recipient's address off, or back on. Revoking does not touch the
     * others: that is the point of issuing an address per person.
     */
    public LinkRecipient setRecipientRevoked(long linkId, long recipientId, boolean revoked) {
        LinkRecipient recipient = requireRecipient(linkId, recipientId);
        if (revoked) {
            recipients.updateStatus(recipient.id, "REVOKED");
        } else {
            recipients.updateStatus(recipient.id, recipient.claimed() ? "BOUND" : "ISSUED");
        }
        return recipients.findById(recipientId).orElseThrow();
    }

    public void deleteRecipient(long linkId, long recipientId) {
        requireRecipient(linkId, recipientId);
        recipients.delete(recipientId);
    }

    public int recipientCount(long linkId) { return recipients.countByLink(linkId); }

    public int claimedCount(long linkId) { return recipients.countClaimedByLink(linkId); }

    String generateShortCode() {
        StringBuilder sb = new StringBuilder(24);
        for (int i = 0; i < 24; i++) {
            sb.append(CHARS.charAt(RANDOM.nextInt(CHARS.length())));
        }
        return sb.toString();
    }

    /** What BCryptPasswordEncoder writes; anything else on a link is the legacy hashCode. */
    private static final java.util.regex.Pattern BCRYPT =
        java.util.regex.Pattern.compile("\\$2[aby]?\\$\\d\\d\\$[./0-9A-Za-z]{53}");

    private String hashPassword(String password) {
        return encoder.encode(password);
    }
}
