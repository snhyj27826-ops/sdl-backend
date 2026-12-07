# Node on the server

The backend runs with the system Node (`/usr/bin/node`, from apt/NodeSource).
The version in use is in `.nvmrc` and `engines` in `package.json`.

## Moving to another major

From the Mac, in this repo:

```bash
scp deploy/node/upgrade-node.sh sdl-vps:/root/
ssh sdl-vps 'bash /root/upgrade-node.sh 26'
```

The script stops without changes if `node` was not installed with apt. Otherwise it:
1. installs the new major from NodeSource;
2. runs `npm ci --omit=dev` in `/var/www/sdl-backend` and fixes the ownership;
3. restarts `sdl-backend`, waits for it to answer and prints the startup lines (SMTP, missing assets, errors).

Downtime is the restart, a few seconds.

Afterwards, sign in to sdl-admin (password and 2FA code) and open a member's PDF.
That covers bcrypt, otplib and PDF generation.

**Going back:** `ssh sdl-vps 'bash /root/upgrade-node.sh 20'`.

On the Mac, `nvm use` in each repo picks the version from `.nvmrc`.
Run `nvm alias default 26` to make it the default for new terminals.
Deploys build and test with whatever `node` the terminal has.
