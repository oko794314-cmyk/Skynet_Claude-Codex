"""Skynet accounts: sign-in, trusted devices (three per account), Skynet Defense and the synced storage.

`store` + `server` are the account server: it runs inside the core by default and can run on its own
(`python -m skynet_core.accounts`) when several computers and phones must share one account base.
`client` is what the window talks to: it keeps this computer's session and forwards calls to that server.
"""
