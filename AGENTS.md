# Working on ???

- Keep route wiring in `src/routes`, UI in `src/components/lab` and behaviour in `src/lib/lab`.
- Use the Zod spec boundary. Never execute model output. Keep the sandbox runtime dependency-free and test the HTML export without a network.
- Keep uploaded data separate from model suggestions. Use `bindRows` when displaying or exporting an interface.
- Route page imports through the public HTTPS reader. Check redirects and maintain response size and time limits.
- Preserve the boundary between guest storage and each signed-in account. Adopt guest work only after explicit consent.
- Keep the five film frames in `public/frames` and their order in `gallery.ts`.
- Route agent requests through `startRun` and release creation through `buildRelease`. Update the Rust inspector and cross-language tests when the HTML format changes.
- Keep the Java report in sync with the Trials CSV header and `stats.ts`. Run the checks documented in the README before sharing changes.
- Keep server credentials out of version control and browser bundles.

## Commit titles

GitHub shows the latest subject beside every path it touches. Name the specific subsystem and what changed. Put the distinguishing detail early enough to survive a narrow file listing. Keep unrelated changes in separate commits and group files that implement the same fix.
