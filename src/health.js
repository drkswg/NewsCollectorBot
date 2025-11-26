'use strict';

const http = require('http');
const mongoose = require('mongoose');

let botInstance;
let mtprotoClientGetter;

function setBotInstance(bot) {
  botInstance = bot;
}

function setMtprotoClientGetter(getter) {
  mtprotoClientGetter = getter;
}

async function checkHealth() {
  const status = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    checks: {}
  };

  // Check MongoDB connection
  try {
    if (mongoose.connection.readyState === 1) {
      status.checks.mongodb = { status: 'connected', state: mongoose.connection.readyState };
    } else {
      status.checks.mongodb = { status: 'disconnected', state: mongoose.connection.readyState };
      status.status = 'unhealthy';
    }
  } catch (e) {
    status.checks.mongodb = { status: 'error', error: e.message };
    status.status = 'unhealthy';
  }

  // Check Telegraf bot
  try {
    if (botInstance && botInstance.botInfo) {
      status.checks.bot = { status: 'running', username: botInstance.botInfo.username };
    } else {
      status.checks.bot = { status: 'unknown' };
    }
  } catch (e) {
    status.checks.bot = { status: 'error', error: e.message };
    status.status = 'degraded';
  }

  // Check MTProto client (lightweight check - just verify getter exists)
  try {
    if (mtprotoClientGetter) {
      status.checks.mtproto = { status: 'available' };
    } else {
      status.checks.mtproto = { status: 'not_initialized' };
    }
  } catch (e) {
    status.checks.mtproto = { status: 'error', error: e.message };
  }

  return status;
}

function createHealthServer(port = 3000) {
  const server = http.createServer(async (req, res) => {
    if (req.url === '/health' || req.url === '/') {
      try {
        const health = await checkHealth();
        const statusCode = health.status === 'healthy' ? 200 : 503;
        res.writeHead(statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(health, null, 2));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', error: e.message }));
      }
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    }
  });

  server.listen(port, () => {
    console.log(`Health check server listening on port ${port}`);
  });

  return server;
}

module.exports = { createHealthServer, setBotInstance, setMtprotoClientGetter };
