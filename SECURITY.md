# Security

Please keep suspected vulnerabilities out of public issues, pull requests and test fixtures. Use **Security → Report a vulnerability** on GitHub if available. If the private form is unavailable, request a private contact channel without describing the vulnerability.

Include the revision, affected browser or build tool, expected behaviour and a minimal reproduction with synthetic data. Remove credentials, local paths and identifying details from traces and recordings.

## Trust boundaries

- The player accepts a piece identifier from the URL and selects from a local catalogue. It expects trusted score pages and inserts generated SVG into the document. Review new scores, artwork, credit links and the generated pages before distributing a build.
- The edition converters execute LilyPond on digest-checked sources. Review changes to downloads and their pinned digests together. A matching checksum identifies a file but cannot establish that it is safe.
- Use an isolated environment for unfamiliar contributions. Keep credentials out of builds and serve only the static output. Browser traces and local caches can contain information unrelated to the site.
