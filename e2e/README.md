# Stage browser tests

These are end-to-end flows that drive a real, headed Chrome on a virtual display (Xvfb)
against the deployed stage site, https://passlink-stage.ddak.app. They are not part of
`./mvnw test` and nothing runs them automatically. **Stage data is real**, so every flow
works only with data it makes itself, under the test accounts, with titles starting `[E2E]`.

```
bash e2e/run.sh F03            # one flow
bash e2e/run.sh F03 F04        # several, in order
bash e2e/run.sh                # all of them
node e2e/report.mjs            # rebuild docs/audits/2026-12-18-e2e/RESULTS.md
```

- **Accounts.** `e2e/tools/E2eAccounts.java` creates the test accounts in the stage schema
  (`org`, `org2`, `linkonly`, `owner`) and resets their passwords and lockouts if they exist.
  Passwords are in `~/.config/passlink/e2e-<name>.pass` and are read only inside programs.
  Run it from the repository root:
  `java -cp <postgresql.jar>:<spring-security-crypto.jar>:<commons-logging.jar> e2e/tools/E2eAccounts.java`
  (the jars are under `~/.m2/repository`).
- **Mail.** Stage sends through this machine's postfix. Mail to `taijun+<tag>@localhost.localdomain`
  is delivered to `/var/mail/taijun`; `waitMail()` in `lib.mjs` reads it and pulls the links out.
- **Passkeys** come from a CDP virtual authenticator (`authenticator(page)`); a passkey made
  on one authenticator stays with it, which is how "another device" is simulated.
- **Camera.** `qrClip(name, text)` makes a y4m clip of a QR code; a context created with
  `{ video }` gives Chrome that clip as its camera.
- **State.** Flows share ids and tokens through `e2e/.state/state.json` (`remember`/`state`).
  Results go to `e2e/results/<flow>.json`; failing steps are screenshotted into `e2e/.shots/`.
- `E2E_HEADLESS=1` runs without a display; `E2E_BASE` points the flows at another server.
