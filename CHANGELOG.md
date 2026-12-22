# Changelog

All notable changes to eterpost-sorter. Versions follow [Semantic Versioning](https://semver.org/);
before 1.0 a minor version brings new features and a patch version brings fixes.

## 0.6.0 — 2026-12-22

- Bounces of eterpost-server single messages (envelope `<user>+msg-<id>-<signature>@`,
  found in To, in `for <…>` of any Received header or in `X-Eterpost-Message` of the
  returned copy) are reported to `POST /messages/<id>/events` of eterpost-server with
  their kind (`permanent`, `temporary`, `spam`), status, diagnostic, date and auth
  details. Such bounces do not exclude the address from mailings, are not counted in
  mailing statistics and are deleted after processing.
- A letter from a person to a `+msg-` address is not forwarded: `forwardTo` gets a short
  notice (sender, subject, date, message id) and the letter is deleted.
- Fixed: with an array of database drivers, bounce details (date, diagnostic, auth)
  were lost and the `webhook` driver got only the address and status.

## 0.5.0 — 2026-12-09

- Bounces carry details on how the bounced letter was authenticated: DKIM signatures,
  envelope sender and From domain of the returned copy, SPF/DKIM/DMARC results if a server
  added them, and the auth methods named in the diagnostic text. Drivers get them as
  `details.auth`; the `webhook` driver sends them as the `auth` field.

## 0.4.0 — 2026-12-01

- New `webhook` database driver: reports every address excluded for a delivery error to
  another system over HTTP (`{address, status, diagnostic, date}` with a Bearer key), for
  example the Etersoft sales system. Combine it with `mail-server` in a `database` array.
- The DSN handler passes the DSN status, a description, the bounce date and the diagnostic
  code to the database drivers; non-standard bounces get `5.0.0` or `4.0.0` by failure type.

## 0.3.0 — 2026-11-10

The first tagged release under the Eterpost organization.

- The unsubscribe address may carry the mailing number: `<user>+unsubscribe-<number>@…`.
  The number is passed to eterpost-server, which then unsubscribes the address only within
  the space of that mailing. The plain `<user>+unsubscribe@…` keeps unsubscribing from all.
- Delivery errors are recorded in the list of their mailing.
- Rejections are recognised as spam by a configurable set of patterns (`spamPatterns`).
- Letters from people are forwarded with the original message attached.
- The mailing of a delivery error is remembered in address statistics.
- An API key is sent to eterpost-server; the EHLO name of the SMTP server is configurable.
- Every run's result is saved to Redis (shown in the eterpost-server web client).
- Unsubscribe by mail only affects mailings with List-Unsubscribe.
- List-Id is read from the raw header.
- Modernized for Node.js 22; Dockerfile.

## 0.2.0

The original Etersoft mail-sorter (2018–2020).
