package com.bbc.sms.academic;

import com.bbc.sms.documents.OfficialDocumentDtos.VerificationView;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.UUID;

/** Public, deliberately minimal verification surface used by bulletin QR marks. */
@RestController
@RequestMapping("/api/public/report-card-verification")
public class PublicReportCardVerificationController {
    private final JdbcTemplate jdbc;
    public PublicReportCardVerificationController(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    @GetMapping("/{snapshotId}")
    public VerificationView verify(@PathVariable UUID snapshotId,
                                   @RequestParam(required = false) String checksum) {
        return jdbc.query("""
                SELECT b.state,b.snapshot_hash,b.published_at,
                       coalesce(g.document_number,'REPORT_CARD-' || b.id::text)
                  FROM bulletin_version b
                  LEFT JOIN LATERAL (
                       SELECT document_number
                         FROM generated_document
                        WHERE aggregate_type='BulletinVersion'
                          AND aggregate_id=b.id::text
                          AND status='ISSUED'
                        ORDER BY generated_at DESC
                        LIMIT 1
                  ) g ON true
                 WHERE b.id=?
                """,
                rs -> {
                    if (!rs.next()) return new VerificationView(snapshotId.toString(), "REPORT_CARD", null, "NOT_FOUND", null, null, false);
                    String state = rs.getString(1);
                    String hash = rs.getString(2);
                    Instant issued = rs.getTimestamp(3) == null ? null : rs.getTimestamp(3).toInstant();
                    String documentNumber = rs.getString(4);
                    boolean validState = "PUBLISHED".equals(state);
                    boolean validChecksum = checksum == null || checksum.isBlank() || checksum.equalsIgnoreCase(hash);
                    return new VerificationView(documentNumber, "REPORT_CARD", "School report card", state,
                            issued, hash, validState && validChecksum);
                }, snapshotId);
    }

    /** A phone camera opens this small page directly from the printed QR code. */
    @GetMapping(value = "/{snapshotId}/page", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> verificationPage(@PathVariable UUID snapshotId) {
        return verificationPage(verify(snapshotId, null));
    }

    /** Current QR codes use a random durable token, not a database implementation ID. */
    @GetMapping("/token/{token}")
    public VerificationView verifyToken(@PathVariable UUID token) {
        return jdbc.query("""
                SELECT v.document_state,v.snapshot_hash,v.created_at,
                       coalesce(g.document_number,'REPORT_CARD-' || v.verification_token::text)
                  FROM report_card_verification v
                  LEFT JOIN LATERAL (
                       SELECT document_number
                         FROM generated_document
                        WHERE aggregate_type='BulletinVersion'
                          AND aggregate_id=v.snapshot_id::text
                          AND status='ISSUED'
                        ORDER BY generated_at DESC
                        LIMIT 1
                  ) g ON true
                 WHERE v.verification_token=?
                """, rs -> {
                    if (!rs.next()) return new VerificationView(token.toString(), "REPORT_CARD", null, "NOT_FOUND", null, null, false);
                    String state = rs.getString(1);
                    Instant issued = rs.getTimestamp(3) == null ? null : rs.getTimestamp(3).toInstant();
                    return new VerificationView(rs.getString(4), "REPORT_CARD", "School report card", state,
                            issued, rs.getString(2), "PUBLISHED".equals(state));
                }, token);
    }

    @GetMapping(value = "/token/{token}/page", produces = MediaType.TEXT_HTML_VALUE)
    public ResponseEntity<String> verificationTokenPage(@PathVariable UUID token) {
        return verificationPage(verifyToken(token));
    }

    private ResponseEntity<String> verificationPage(VerificationView result) {
        boolean authentic = result.valid();
        String headline = authentic ? "Bulletin authentique" : "Bulletin non vérifié";
        String detail;
        if (authentic) {
            detail = "Ce bulletin officiel BBC est authentique et correspond à une version publiée.";
        } else if ("NOT_FOUND".equals(result.status())) {
            detail = "Ce code ne correspond à aucun bulletin connu de BBC SMS.";
        } else {
            detail = "Ce bulletin existe, mais cette version n'est pas publiée comme document officiel.";
        }
        String ref = result.documentNumber() == null ? "—" : result.documentNumber();
        String state = result.status() == null ? "—" : result.status();
        String html = """
                <!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
                <title>Vérification de bulletin · BBC SMS</title><style>
                body{margin:0;background:#f4f7fb;font-family:Arial,sans-serif;color:#15263d}.card{max-width:560px;margin:8vh auto;padding:28px;background:#fff;border-radius:18px;box-shadow:0 12px 36px #1b35501f}.brand{font-weight:800;color:#19395c}.badge{display:inline-block;padding:7px 11px;border-radius:999px;font-weight:700;background:%s;color:%s}.ok{background:#eaf8f0;color:#12653d}.no{background:#fff0f0;color:#a92323}h1{margin:20px 0 9px;font-size:28px}p{line-height:1.55}.meta{margin-top:22px;padding-top:15px;border-top:1px solid #dfe7f0}.meta div{margin:7px 0}.small{color:#607087;font-size:13px}</style></head><body><main class="card"><div class="brand">BAYO BILINGUAL COMPLEX · BBC SMS</div>
                <h1>%s</h1><span class="badge %s">%s</span><p>%s</p><section class="meta"><div><b>Référence :</b> %s</div><div><b>État :</b> %s</div></section>
                <p class="small">Cette page vérifie l'authenticité du document sans afficher les résultats scolaires.</p></main></body></html>
                """.formatted(authentic ? "#eaf8f0" : "#fff0f0", authentic ? "#12653d" : "#a92323",
                escape(headline), authentic ? "ok" : "no", authentic ? "Authentique" : "À vérifier",
                escape(detail), escape(ref), escape(state));
        return ResponseEntity.ok().contentType(MediaType.TEXT_HTML).body(html);
    }

    private static String escape(String value) {
        return value == null ? "" : value.replace("&", "&amp;").replace("<", "&lt;")
                .replace(">", "&gt;").replace("\"", "&quot;");
    }
}
