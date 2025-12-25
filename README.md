# NewsCollectorBot

A Telegram bot that monitors channels via MTProto (user client), filters posts by keywords, and delivers matches to your personal chat.
Perfect for staying updated on specific topics across multiple channels without manual checking.

## Features

- 🔐 **MTProto User Client** - Login once, runs headless with session
- 📝 **Keyword Filtering** - Set custom keywords per channel
- 🕐 **Scheduled Collection** - Automatic periodic checks (configurable intervals)
- 💬 **Interactive Commands** - User-friendly conversation-based interface
- 🌍 **Timezone Support** - Set your timezone for accurate timestamps
- 📦 **MongoDB Storage** - Flexible data model for subscriptions and checkpoints

## Quick Start

### Prerequisites

- Node.js 18+
- Telegram bot token from [@BotFather](https://t.me/BotFather)
- Telegram API credentials from [my.telegram.org/apps](https://my.telegram.org/apps)

### 1. Get Your SESSION String

Run locally once to authenticate with Telegram:

```bash
npm install
npm run login
```

Follow the prompts and copy the `SESSION=...` output.

### 2. Configure Environment

```bash
cp env.example .env
```

Edit `.env` and fill in the required values:

```bash
# Required
BOT_TOKEN=your_bot_token_from_botfather
API_ID=your_api_id
API_HASH=your_api_hash
SESSION=your_session_string_from_login

# MongoDB (optional to customize, default works with docker-compose)
# MONGODB_URI=mongodb://mongo:27017/gramjscollector
```

### 3. Run with Docker

```bash
# Starts both bot and MongoDB containers
docker-compose up --build -d
```

Or for development with auto-reload (requires local MongoDB):

```bash
npm install
npm run dev
```

> **Note**: The `docker-compose.yml` includes MongoDB, so you don't need to install it separately.

### 4. Start Using the Bot

Open Telegram and message your bot:

```
/start
```

## Bot Commands

All commands use an interactive conversation flow:

- `/start` - Register and show help
- `/help` - List available commands
- `/set_timezone` - Set your timezone (for accurate timestamps)
- `/add_channel` - Add a channel to monitor
- `/remove_channel` - Remove a channel
- `/list` - Show all your subscriptions
- `/add_kw` - Add keywords for a channel
- `/remove_kw` - Remove keywords
- `/set_period` - Schedule periodic collection (in minutes, 0 to disable)
- `/collect` - Manually collect posts now

### Example Workflow

```
You: /add_channel
Bot: Please enter the channel username or ID
You: @cryptonews

You: /add_kw
Bot: Please enter the channel username or ID
You: @cryptonews
Bot: Please enter keywords separated by commas
You: bitcoin, ethereum, defi

You: /set_period
Bot: Please enter the channel username or ID
You: @cryptonews
Bot: Please enter the collection period in minutes
You: 30

# Now the bot will check @cryptonews every 30 minutes
# and send you posts containing bitcoin, ethereum, or defi
```

## Environment Variables

### Required

| Variable    | Description                                  | Example             |
|-------------|----------------------------------------------|---------------------|
| `BOT_TOKEN` | Telegram bot token from @BotFather           | `123456:ABC-DEF...` |
| `API_ID`    | Telegram API ID from my.telegram.org         | `12345678`          |
| `API_HASH`  | Telegram API hash from my.telegram.org       | `abcdef123456...`   |
| `SESSION`   | GramJS session string (from `npm run login`) | `1AaBbCc...`        |

### Optional (with defaults)

| Variable           | Description                                           | Default                                 |
|--------------------|-------------------------------------------------------|-----------------------------------------|
| `MONGODB_URI`      | MongoDB connection string (required, but has default) | `mongodb://mongo:27017/gramjscollector` |
| `PHONE_NUMBER`     | Phone number for interactive login                    |                                         |
| `ACCOUNT_PASSWORD` | 2FA password if enabled                               |                                         |
| `HEALTH_PORT`      | Health check server port                              | `3000`                                  |
| `NODE_ENV`         | Environment mode                                      | `development`                           |

> **Note**: MongoDB is **required** for the bot to function. The default `MONGODB_URI` works with the included docker-compose setup. For production, use a managed service like MongoDB Atlas.

## Health Check

A health check endpoint is available at `http://localhost:3000/health` (or your configured `HEALTH_PORT`).

Returns JSON with status of:
- MongoDB connection
- Telegraf bot
- MTProto client
- System uptime

Example response:
```json
{
  "status": "healthy",
  "timestamp": "2025-11-26T12:00:00.000Z",
  "uptime": 123.45,
  "checks": {
    "mongodb": { "status": "connected" },
    "bot": { "status": "running", "username": "YourBot" },
    "mtproto": { "status": "available" }
  }
}
```

## Development

### Local Development

```bash
# Install dependencies
npm install

# Run with auto-reload
npm run dev

# Login to get SESSION
npm run login
```

### Project Structure

```
src/
├── index.js              # Entry point, bot initialization
├── collector.js          # MTProto channel message fetching
├── scheduler.js          # Periodic collection jobs
├── health.js             # Health check server
├── models/               # MongoDB schemas
│   ├── user.js
│   ├── subscription.js
│   └── post.js
├── telegram/
│   ├── commands.js       # Bot command handlers
│   └── conversationState.js  # Multi-step conversation management
├── mtproto/
│   ├── client.js         # GramJS client wrapper
│   └── login.js          # Interactive login helper
└── utils/
    ├── format.js         # Message formatting
    ├── timezone.js       # Timezone utilities
    └── logger.js         # Structured logging
```

## Architecture

```
User → Telegram Bot → MongoDB ← Scheduler
           ↓                        ↓
    Command Handlers          MTProto Client
                                    ↓
                              Telegram API
```

- **Telegram Bot** (Telegraf) - Handles user commands and message delivery
- **MTProto Client** (GramJS) - Fetches messages from channels as a user
- **MongoDB** - Stores users, subscriptions, and message checkpoints
- **Scheduler** - Runs periodic collection jobs based on user-configured intervals

## Notes

- Your Telegram user account must have access to target channels (public or joined private)
- The bot and MTProto client are separate - bot handles commands, client fetches messages
- SESSION string is sensitive - keep it secure and never commit to version control
- Keyword matching is case-insensitive substring matching

## Troubleshooting

### Bot not responding
- Verify `BOT_TOKEN` is correct
- Check bot is started: `/start` command
- Review logs for errors

### Can't fetch channel messages
- Ensure your account has access to the channel (join if private)
- Verify `SESSION` string is valid
- Try regenerating session with `npm run login`

### MongoDB connection issues
- Check `MONGODB_URI` is correct
- Ensure MongoDB is running: `docker-compose ps`
- Check MongoDB logs: `docker-compose logs mongo`

### More help
- Check the health endpoint: `http://localhost:3000/health`
- Review application logs: `docker-compose logs -f bot`
- See `DEPLOYMENT.md` for detailed troubleshooting

## License

MIT


