# Security Policy

## Secrets

`config.json` contains your QQ Bot AppSecret and allowed openids. It is ignored by git and must never be committed or shared.

If you accidentally expose your AppSecret, reset it immediately at <https://q.qq.com/>.

## Scope

The bridge only connects to:

- your local OpenCode instance (loopback address)
- the official QQ Bot API (`api.bot.qq.com` / `api.sgroup.qq.com`) or your configured OneBot endpoint

It does not expose a public port or open a tunnel.

## Reporting

Please report security issues privately through GitHub Security Advisories ("Report a vulnerability") instead of opening a public issue.
