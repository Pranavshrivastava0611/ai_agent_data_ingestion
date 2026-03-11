import WebSocket from 'ws';
import * as dotenv from 'dotenv';
import { redis, STREAM_NAME, WATCHLIST_KEY } from './redis';

dotenv.config();

const API_KEY = process.env.HELIUS_API_KEY;

console.log("check for the api key", API_KEY);
if (!API_KEY) {
    console.error("HELIUS_API_KEY environment variable is required.");
    process.exit(1);
}

const MAX_RETRIES = 5;
const INITIAL_RETRY_DELAY = 1000; // 1 second
let retryCount = 0;
let retryDelay = INITIAL_RETRY_DELAY;

function createWebSocket(): WebSocket {
    return new WebSocket(`wss://mainnet.helius-rpc.com/?api-key=${API_KEY}`);
}

async function sendRequest(ws: WebSocket) {
    console.log("Fetching active watchlist from Redis...");
    const userWallets = await redis.smembers(WATCHLIST_KEY);
    console.log(`Monitoring ${userWallets.length} user wallets + 1 static program.`);

    const accountInclude = ["pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA", ...userWallets];

    const request = {
        jsonrpc: "2.0",
        id: 420,
        method: "transactionSubscribe",
        params: [
            {
                accountInclude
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
}

let lastWatchlistSize = 0;
async function checkWatchlistChanges(ws: WebSocket) {
    const userWallets = await redis.smembers(WATCHLIST_KEY);
    if (userWallets.length > lastWatchlistSize) {
        console.log("New wallets detected in watchlist! Reconnecting to update filter...");
        lastWatchlistSize = userWallets.length;
        ws.close(); // Triggers reconnect()
    }
}

function startPing(w: WebSocket): NodeJS.Timeout {
    return setInterval(() => {
        if (w && w.readyState === WebSocket.OPEN) {
            try {
                w.ping();
                console.log('Ping sent');
            } catch (err) {
                console.warn('Ping failed', err instanceof Error ? err.message : err);
            }
        }
    }, 30000);
}

function reconnect() {
    if (retryCount >= MAX_RETRIES) {
        console.error('Maximum retry attempts reached.');
        return;
    }

    console.log(`Attempting to reconnect in \${retryDelay/1000} seconds... (Attempt \${retryCount + 1}/\${MAX_RETRIES})`);

    setTimeout(() => {
        retryCount++;
        retryDelay *= 2; // Exponential backoff
        initializeWebSocket();
    }, retryDelay);
}

function initializeWebSocket() {
    const ws = createWebSocket();
    let pingInterval: NodeJS.Timeout;
    let watchlistInterval: NodeJS.Timeout;

    ws.on('open', () => {
        console.log('✅ Connected to Helius');
        retryCount = 0;
        retryDelay = INITIAL_RETRY_DELAY;

        // Subscribe to explicit streams optionally if "transactionSubscribe" does not exist 
        // or keep custom methods
        sendRequest(ws);
        pingInterval = startPing(ws);
        watchlistInterval = setInterval(() => checkWatchlistChanges(ws), 30000);
    });

    ws.on('message', async function incoming(data: WebSocket.RawData) {
        const messageStr = data.toString('utf8');
        try {
            const messageObj = JSON.parse(messageStr);

            if (messageObj.result !== undefined && messageObj.id === 420) {
                console.log('Subscription confirmed:', messageObj);
                return;
            }

            if (messageObj.params && messageObj.params.result) {
                const transaction = messageObj.params.result;

                // Ensure signature is dynamically parsed avoiding crashes via fallback defaults
                const signature = transaction?.signature || transaction?.transaction?.signatures?.[0] || 'unknown_sig';

                console.log(`Received transaction: \${signature}`);

                try {
                    // Push every transaction to Redis Stream with XADD storing raw json via string serialization
                    await redis.xadd(STREAM_NAME, "MAXLEN", "~", 500, "*", "data", JSON.stringify(transaction), "signature", signature);
                    console.log(`Pushed to stream: \${signature}`);
                } catch (redisErr) {
                    console.error(`Failed to push to Redis stream:`, redisErr);
                }
            }
        } catch (e) {
            console.error('Failed to parse JSON msg:', e);
        }
    });

    ws.on('error', function error(err: Error) {
        console.error('WebSocket error:', err);
    });

    ws.on('close', function close() {
        console.log('WebSocket is closed... initiating reconnect process');
        if (pingInterval) {
            clearInterval(pingInterval);
        }
        if (watchlistInterval) {
            clearInterval(watchlistInterval);
        }
        reconnect();
    });
}

// Ensure the shutdown mechanism appropriately kills child logic 
process.on('SIGINT', () => {
    console.log('Shutting down collector...');
    redis.quit();
    process.exit(0);
});
initializeWebSocket();
