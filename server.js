
const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");

const port = Number(process.env.PORT || 3000);

// Render hosting ke liye 0.0.0.0 zaroori hai
const host = "0.0.0.0";

const adminPassword = process.env.ADMIN_PASSWORD;
const sessionDurationMs = 8 * 60 * 60 * 1000;
const maxBodyBytes = 16 * 1024;

const allowedAssistance = new Set([
    "Hospital Assistance",
    "Home Assistance",
    "General Enquiry"
]);

const allowedStatuses = new Set(["New", "Pending", "Completed"]);

if (!adminPassword || adminPassword.length < 12) {
    console.error("Set ADMIN_PASSWORD to a password at least 12 characters long before starting the server.");
    process.exit(1);
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error("PORT must be a valid TCP port.");
    process.exit(1);
}

const databasePath = path.resolve(
    process.env.DATABASE_PATH ||
    path.join(__dirname, "data", "medicine-dost.sqlite")
);

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const database = new DatabaseSync(databasePath);

database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS enquiries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        mobile TEXT NOT NULL,
        assistance TEXT NOT NULL,
        message TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'New'
            CHECK (status IN ('New', 'Pending', 'Completed')),
        created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS enquiries_status_created_idx
        ON enquiries (status, created_at DESC);
`);

const sessions = new Map();
const loginAttempts = new Map();

const passwordSalt = crypto.randomBytes(16);
const expectedPasswordHash = crypto.scryptSync(
    adminPassword,
    passwordSalt,
    64
);

const mimeTypes = {
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8"
};

const staticFiles = new Map([
    ["/", "index.html"],
    ["/index.html", "index.html"],
    ["/style.css", "style.css"],
    ["/script.js", "script.js"],
    ["/admin.html", "admin.html"],
    ["/admin.css", "admin.css"],
    ["/admin.js", "admin.js"]
]);

function sendJson(response, status, value, headers = {}) {
    response.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        ...headers
    });

    response.end(JSON.stringify(value));
}

function requestError(status, message) {
    const error = new Error(message);
    error.status = status;
    return error;
}

async function readJson(request) {
    const chunks = [];
    let size = 0;

    for await (const chunk of request) {
        size += chunk.length;

        if (size > maxBodyBytes) {
            throw requestError(413, "Request body is too large.");
        }

        chunks.push(chunk);
    }

    let value;

    try {
        value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
        throw requestError(400, "A valid JSON object is required.");
    }

    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw requestError(400, "A JSON object is required.");
    }

    return value;
}

function getCookie(request, name) {
    const cookies = request.headers.cookie || "";

    const entry = cookies
        .split(";")
        .map(value => value.trim())
        .find(value => value.startsWith(`${name}=`));

    return entry ? entry.slice(name.length + 1) : "";
}

function getSession(request) {
    const token = getCookie(request, "md_admin");
    const expiresAt = sessions.get(token);

    if (!expiresAt || expiresAt <= Date.now()) {
        sessions.delete(token);
        return "";
    }

    return token;
}

function requireSession(request, response) {
    if (!getSession(request)) {
        sendJson(response, 401, {
            error: "Please sign in to continue."
        });

        return false;
    }

    return true;
}

function checkSameOrigin(request, response) {
    const origin = request.headers.origin;
    let originHost = "";

    try {
        if (origin) {
            originHost = new URL(origin).host;
        }
    } catch {
        sendJson(response, 403, {
            error: "Cross-origin requests are not allowed."
        });

        return false;
    }

    if (origin && originHost !== request.headers.host) {
        sendJson(response, 403, {
            error: "Cross-origin requests are not allowed."
        });

        return false;
    }

    return true;
}

function getStats() {
    const counts = database.prepare(
        "SELECT status, COUNT(*) AS count FROM enquiries GROUP BY status"
    ).all();

    const byStatus = Object.fromEntries(
        counts.map(row => [row.status, row.count])
    );

    return {
        total: Object.values(byStatus).reduce(
            (sum, count) => sum + count,
            0
        ),
        new: byStatus.New || 0,
        pending: byStatus.Pending || 0,
        completed: byStatus.Completed || 0
    };
}

function getEnquiries() {
    const enquiries = database.prepare(`
        SELECT
            id,
            name,
            mobile,
            assistance,
            message,
            status,
            created_at AS createdAt
        FROM enquiries
        ORDER BY created_at DESC, id DESC
    `).all();

    return {
        enquiries,
        stats: getStats()
    };
}

function validateEnquiry(data) {
    const name = typeof data.name === "string"
        ? data.name.trim()
        : "";

    const mobile = typeof data.mobile === "string"
        ? data.mobile.trim()
        : "";

    const assistance = typeof data.assistance === "string"
        ? data.assistance
        : "";

    const message = typeof data.message === "string"
        ? data.message.trim()
        : "";

    if (name.length < 1 || name.length > 80) {
        throw requestError(
            400,
            "Name must be between 1 and 80 characters."
        );
    }

    if (!/^\d{10}$/.test(mobile)) {
        throw requestError(
            400,
            "Enter a valid 10-digit mobile number."
        );
    }

    if (!allowedAssistance.has(assistance)) {
        throw requestError(
            400,
            "Choose a valid assistance type."
        );
    }

    if (message.length < 1 || message.length > 1200) {
        throw requestError(
            400,
            "Message must be between 1 and 1200 characters."
        );
    }

    return {
        name,
        mobile,
        assistance,
        message
    };
}

function getLoginAttempt(ip) {
    const entry = loginAttempts.get(ip);

    if (!entry || entry.resetAt <= Date.now()) {
        loginAttempts.delete(ip);
        return null;
    }

    return entry;
}

async function handleApi(request, response, url) {

    // CHECK ADMIN SESSION
    if (
        request.method === "GET" &&
        url.pathname === "/api/session"
    ) {
        sendJson(response, 200, {
            authenticated: Boolean(getSession(request))
        });

        return;
    }

    // ADMIN LOGIN
    if (
        request.method === "POST" &&
        url.pathname === "/api/login"
    ) {
        if (!checkSameOrigin(request, response)) return;

        const ip = request.socket.remoteAddress || "unknown";
        const attempt = getLoginAttempt(ip);

        if (attempt && attempt.count >= 5) {
            sendJson(response, 429, {
                error: "Too many sign-in attempts. Try again in 15 minutes."
            });

            return;
        }

        const body = await readJson(request);

        const supplied = typeof body.password === "string"
            ? body.password
            : "";

        const suppliedHash = crypto.scryptSync(
            supplied,
            passwordSalt,
            64
        );

        if (!crypto.timingSafeEqual(
            suppliedHash,
            expectedPasswordHash
        )) {
            const current = attempt || {
                count: 0,
                resetAt: Date.now() + 15 * 60 * 1000
            };

            current.count += 1;
            loginAttempts.set(ip, current);

            sendJson(response, 401, {
                error: "The password is incorrect."
            });

            return;
        }

        loginAttempts.delete(ip);

        const token = crypto.randomBytes(32).toString("base64url");

        sessions.set(
            token,
            Date.now() + sessionDurationMs
        );

        const cookie = [
            `md_admin=${encodeURIComponent(token)}`,
            "HttpOnly",
            "SameSite=Strict",
            "Path=/",
            `Max-Age=${Math.floor(sessionDurationMs / 1000)}`
        ];

        if (request.socket.encrypted) {
            cookie.push("Secure");
        }

        sendJson(response, 200, {
            ok: true
        }, {
            "Set-Cookie": cookie.join("; ")
        });

        return;
    }

    // SUBMIT CUSTOMER ENQUIRY
    if (
        request.method === "POST" &&
        url.pathname === "/api/enquiries"
    ) {
        if (!checkSameOrigin(request, response)) return;

        const enquiry = validateEnquiry(
            await readJson(request)
        );

        const result = database.prepare(`
            INSERT INTO enquiries (
                name,
                mobile,
                assistance,
                message,
                status,
                created_at
            )
            VALUES (?, ?, ?, ?, 'New', ?)
        `).run(
            enquiry.name,
            enquiry.mobile,
            enquiry.assistance,
            enquiry.message,
            new Date().toISOString()
        );

        sendJson(response, 201, {
            ok: true,
            id: Number(result.lastInsertRowid)
        });

        return;
    }

    // ADMIN LOGOUT
    if (
        request.method === "POST" &&
        url.pathname === "/api/logout"
    ) {
        if (!checkSameOrigin(request, response)) return;

        const token = getCookie(request, "md_admin");

        sessions.delete(token);

        sendJson(response, 200, {
            ok: true
        }, {
            "Set-Cookie":
                "md_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
        });

        return;
    }

    // FETCH ALL ENQUIRIES
    if (
        request.method === "GET" &&
        url.pathname === "/api/enquiries"
    ) {
        if (!requireSession(request, response)) return;

        sendJson(response, 200, getEnquiries());

        return;
    }

    // UPDATE ENQUIRY STATUS
    const match = url.pathname.match(/^\/api\/enquiries\/(\d+)$/);

    if (
        request.method === "PATCH" &&
        match
    ) {
        if (!checkSameOrigin(request, response)) return;
        if (!requireSession(request, response)) return;

        const id = Number(match[1]);
        const body = await readJson(request);

        if (!allowedStatuses.has(body.status)) {
            throw requestError(
                400,
                "Choose a valid enquiry status."
            );
        }

        const result = database.prepare(
            "UPDATE enquiries SET status = ? WHERE id = ?"
        ).run(body.status, id);

        if (result.changes === 0) {
            throw requestError(404, "Enquiry not found.");
        }

        sendJson(response, 200, {
            ok: true
        });

        return;
    }

    sendJson(response, 404, {
        error: "API endpoint not found."
    });
}

async function handleRequest(request, response) {
    try {
        const url = new URL(
            request.url,
            `http://${request.headers.host || "localhost"}`
        );

        if (url.pathname.startsWith("/api/")) {
            await handleApi(request, response, url);
            return;
        }

        if (
            request.method !== "GET" &&
            request.method !== "HEAD"
        ) {
            sendJson(response, 405, {
                error: "Method not allowed."
            }, {
                Allow: "GET, HEAD"
            });

            return;
        }

        if (url.pathname === "/favicon.ico") {
            response.writeHead(204);
            response.end();
            return;
        }

        const fileName = staticFiles.get(url.pathname);

        if (!fileName) {
            sendJson(response, 404, {
                error: "Page not found."
            });

            return;
        }

        const filePath = path.join(__dirname, fileName);
        const content = fs.readFileSync(filePath);

        response.writeHead(200, {
            "Content-Type": mimeTypes[path.extname(filePath)],
            "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy":
                "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'"
        });

        response.end(
            request.method === "HEAD"
                ? undefined
                : content
        );

    } catch (error) {
        if (response.headersSent) {
            response.destroy();
            return;
        }

        if (error.status) {
            sendJson(response, error.status, {
                error: error.message
            });

            return;
        }

        console.error("Request failed:", error);

        sendJson(response, 500, {
            error: "The server could not complete the request."
        });
    }
}

const server = http.createServer(handleRequest);

// RENDER HOSTING CONFIGURATION
server.listen(port, host, () => {
    console.log(`Medicine Dost server running on port ${port}`);
    console.log(`Host: ${host}`);
    console.log(`SQLite database: ${databasePath}`);
});

// CLEAN EXPIRED SESSIONS AND LOGIN ATTEMPTS
setInterval(() => {
    const now = Date.now();

    for (const [token, expiresAt] of sessions) {
        if (expiresAt <= now) {
            sessions.delete(token);
        }
    }

    for (const [ip, attempt] of loginAttempts) {
        if (attempt.resetAt <= now) {
            loginAttempts.delete(ip);
        }
    }
}, 60 * 1000).unref();

// CLOSE DATABASE SAFELY
function closeDatabase() {
    database.close();
}

process.on("SIGINT", () => {
    server.close(closeDatabase);
});

process.on("SIGTERM", () => {
    server.close(closeDatabase);
});
