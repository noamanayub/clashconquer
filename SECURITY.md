# Security Policy

## Supported Versions

Security updates are applied to the latest `main` branch of **Clash & Conquer**.

| Branch / Version | Supported |
|---|---|
| `main` (latest) | Yes |
| Older commits | No |

## Reporting a Vulnerability

If you discover a security vulnerability (for example: authentication bypass, CSRF weakness, privilege escalation, SQL/command injection, WebSocket/Colyseus exploit, or dependency CVE), **please do not open a public GitHub issue**.

Instead, report it privately:
1. Use GitHub's **Private Vulnerability Reporting** ("Report a vulnerability" under the repository's **Security** tab), or
2. Contact the repository maintainer directly via GitHub (`@noamanayub`) with:
   - A clear description of the vulnerability and affected files
   - Steps to reproduce or a minimal proof-of-concept
   - Potential impact assessment

We aim to acknowledge reports within **48 hours** and provide a fix or mitigation plan as quickly as possible.

## Security Standards for Contributors

All contributions must uphold these baseline rules:

1. **No Secrets in Git**: Never commit `.env`, `.local/`, database dumps, JWT secrets, or private keys.
2. **Server Authority**: Never trust client-supplied damage values, item stats, currency balances, or teleport coordinates. Validate all inputs on the server with Zod schemas and authoritative state checks.
3. **Auth and Origin Protection**: Preserve CSRF/origin checks, `HttpOnly` cookie flags, password hashing, and session revocation logic in `apps/server`.
4. **Database Safety**: Use Prisma's parameterized queries. Never interpolate untrusted strings into raw SQL.
5. **Clean Dependencies**: Run `npm audit` before opening a Pull Request and avoid deprecated or vulnerable packages.
