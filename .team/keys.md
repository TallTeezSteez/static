# Keys

A key is a password for a program. It lives in 1Password and in the hosting settings, never in files, cards, logs or chat.

- **The owner puts keys in himself.** Tell him the exact clicks: where to make it, what to allow, where to paste it. In T3 Code, `request_secret` opens a private box when a command really needs one.
- **Same kind of name for every key,** in the 1Password vault "Dev Keys": `App - Service - What it is`, like `Tagged - Google - Client Secret`. A key for all apps starts with `All apps`.
- **Smallest key that works:** one app, one job, test before real. Previews get their own.
- **Leaked, even for a minute?** Replace it first, clean up second.

## When a key runs out
Set the expiration date on the key's item in 1Password, and put how to replace it in the notes there. New key? Tell the owner the date in the same turn. `.env.example` in the app lists the names of the keys it needs, never a value. The old key goes only after the new one works.
