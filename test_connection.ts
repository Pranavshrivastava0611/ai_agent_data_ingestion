import Redis from 'ioredis';
import WebSocket from 'ws';
import * as dotenv from 'dotenv';
dotenv.config();

const API_KEY = process.env.HELIUS_API_KEY;
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

async function test() {
    console.log("Testing Redis connection...");
    const redis = new Redis(REDIS_URL);
    try {
        await redis.ping();
        console.log("✅ Redis connected!");
        const watchlist = await redis.smembers("active_watchlist");
        console.log("Watchlist:", watchlist);
    } catch (err) {
        console.error("❌ Redis connection failed:", err);
    } finally {
        redis.quit();
    }

    console.log("\nTesting Helius WebSocket connection...");
    if (!API_KEY) {
        console.error("❌ HELIUS_API_KEY is missing!");
        return;
    }

    const ws = new WebSocket(`wss://mainnet.helius-rpc.com/?api-key=${API_KEY}`);
    
    ws.on('open', () => {
        console.log("✅ Helius WebSocket connected!");
        const request = {
            jsonrpc: "2.0",
            id: 420,
            method: "transactionSubscribe",
            params: [
                {
                    accountInclude: ["pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA"]
                },
                {
                    commitment: "processed",
                    encoding: "jsonParsed",
                    transactionDetails: "full",
                    maxSupportedTransactionVersion: 0
                }
            ]
        };
        ws.send(JSON.stringify(request));
        console.log("Subscription request sent.");
    });

    ws.on('message', (data) => {
        console.log("📩 Received message from Helius:", data.toString());
        ws.close();
    });

    ws.on('error', (err) => {
        console.error("❌ Helius WebSocket error:", err);
    });

    ws.on('close', () => {
        console.log("Helius WebSocket closed.");
    });

    setTimeout(() => {
        if (ws.readyState === WebSocket.CONNECTING) {
            console.error("❌ Helius WebSocket timed out while connecting.");
            ws.terminate();
        }
    }, 10000);
}

test();
