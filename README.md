# NewsCollectorBot

Collects Telegram channel posts via MTProto (GramJS user client), filters by per-channel keywords, and delivers matches via a Telegraf bot. Stores checkpoints and supports on-demand and scheduled collections.

## Features
- MTProto user client (login once, session string)
- Per-user channel subscriptions with per-channel keyword lists
- On-demand collect and periodic scheduler
- Delivery to your Telegram chat via bot
- MongoDB storage (NoSQL fits flexible keywords and checkpoints)
- Dockerized (bot + MongoDB)

## Env
Required:
- BOT_TOKEN=123456:ABC...
- API_ID=your_api_id
- API_HASH=your_api_hash
Optional:
- SESSION=exported_session_string (preferred for headless)
- PHONE_NUMBER=+123456789 (interactive login helper)
- ACCOUNT_PASSWORD=2FA password (if enabled)
- MONGODB_URI=mongodb://mongo:27017/gramjscollector

## First-time login
1) Run once locally to obtain SESSION:
```
npm i
npm run login
```
Paste the printed `SESSION=` into your environment.

## Run (Docker)
```
docker-compose up --build -d
```

## Bot Commands
- /addchannel <username_or_id>
- /removechannel <username_or_id>
- /addkw <channel> <kw1,kw2,...>
- /removekw <channel> <kw1,kw2,...>
- /setperiod <channel> <minutes>
- /collect <channel> [since_message_id]
- /list, /help

Notes:
- Your user account must be able to view the channels you target (public or joined private).
- MTProto user client is separate from the bot; the bot is only for commands and delivery.


