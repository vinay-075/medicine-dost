require("dotenv").config();

const http = require("node:http");
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const Busboy = require("busboy");
const { createClient } = require("@supabase/supabase-js");

const port = Number(process.env.PORT || 3000);
const host = "0.0.0.0";

const adminPassword = process.env.ADMIN_PASSWORD;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const storageBucket = process.env.SUPABASE_STORAGE_BUCKET || "prescriptions";

const sessionDurationMs = 8 * 60 * 60 * 1000;
const maxFileSize = 5 * 1024 * 1024;
const maxFiles = 5;

const allowedStatuses = new Set(["New", "Pending", "Completed"]);

if (!adminPassword || adminPassword.length < 12) {
  console.error("ADMIN_PASSWORD must contain at least 12 characters.");
  process.exit(1);
}

if (!supabaseUrl || !supabaseKey) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT must be a valid TCP port.");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

const sessions = new Map();
const loginAttempts = new Map();

const passwordSalt = crypto.randomBytes(16);
const expectedPasswordHash = crypto.scryptSync(adminPassword, passwordSalt, 64);

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

const staticFiles = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/style.css", "style.css"],
  ["/script.js", "script.js"],
  ["/preferences.js", "preferences.js"],
  ["/admin.html", "admin.html"],
  ["/admin.css", "admin.css"],
  ["/admin.js", "admin.js"],
]);

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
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

    if (size > 16 * 1024) {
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
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name}=`));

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
      error: "Please sign in to continue.",
    });

    return false;
  }

  return true;
}

function checkSameOrigin(request, response) {
  const origin = request.headers.origin;

  if (!origin) return true;

  try {
    const originHost = new URL(origin).host;

    if (originHost !== request.headers.host) {
      sendJson(response, 403, {
        error: "Cross-origin requests are not allowed.",
      });

      return false;
    }
  } catch {
    sendJson(response, 403, {
      error: "Invalid request origin.",
    });

    return false;
  }

  return true;
}

function getLoginAttempt(ip) {
  const entry = loginAttempts.get(ip);

  if (!entry || entry.resetAt <= Date.now()) {
    loginAttempts.delete(ip);
    return null;
  }

  return entry;
}

// Validate the actual file content, not only its extension.
function detectFileType(buffer) {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return {
      mime: "image/jpeg",
      extension: ".jpg",
    };
  }

  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return {
      mime: "image/png",
      extension: ".png",
    };
  }

  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return {
      mime: "image/webp",
      extension: ".webp",
    };
  }

  if (buffer.subarray(0, 5).toString("ascii") === "%PDF-") {
    return {
      mime: "application/pdf",
      extension: ".pdf",
    };
  }

  return null;
}

// Read customer form and prescription files.
async function readMultipart(request) {
  const contentType = request.headers["content-type"] || "";

  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw requestError(415, "Please submit the form with its documents.");
  }

  let parser;

  try {
    parser = Busboy({
      headers: request.headers,
      limits: {
        files: maxFiles,
        fileSize: maxFileSize,
        fields: 10,
        fieldSize: 5000,
      },
    });
  } catch {
    throw requestError(400, "Invalid upload request.");
  }

  const fields = {};
  const files = [];
  const fileTasks = [];

  let fileError = null;
  let limitReached = false;
  let fieldError = false;

  parser.on("field", (name, value, info) => {
    if (info.valueTruncated || info.nameTruncated) {
      fieldError = true;
      return;
    }

    fields[name] = value;
  });

  parser.on("filesLimit", () => {
    limitReached = true;
  });

  parser.on("fieldsLimit", () => {
    fieldError = true;
  });

  parser.on("file", (fieldName, stream, info) => {
    if (fieldName !== "documents" || !info.filename) {
      stream.resume();
      return;
    }

    const task = (async () => {
      const chunks = [];
      let size = 0;

      for await (const chunk of stream) {
        size += chunk.length;
        chunks.push(chunk);
      }

      if (stream.truncated) {
        throw requestError(413, "Each document must be 5 MB or smaller.");
      }

      const buffer = Buffer.concat(chunks);
      const detected = detectFileType(buffer);

      if (!detected) {
        throw requestError(
          400,
          "Only valid JPG, PNG, WEBP and PDF documents are allowed.",
        );
      }

      if (info.mimeType !== detected.mime) {
        throw requestError(400, "A document has an invalid file type.");
      }

      const originalName =
        path
          .basename(info.filename.replace(/\\/g, "/"))
          .replace(/[^\w.-]/g, "_")
          .slice(0, 100) || "prescription";

      files.push({
        buffer,
        mimeType: detected.mime,
        extension: detected.extension,
        originalName,
        size: buffer.length,
      });
    })();

    task.catch((error) => {
      fileError = fileError || error;
    });

    fileTasks.push(task);
  });

  const parsing = new Promise((resolve, reject) => {
    parser.on("close", resolve);
    parser.on("error", reject);
    request.on("error", reject);
  });

  request.pipe(parser);

  await parsing;
  await Promise.all(fileTasks);

  if (fieldError) {
    throw requestError(400, "One or more form fields are too large.");
  }

  if (limitReached) {
    throw requestError(400, "You can upload a maximum of 5 documents.");
  }

  if (fileError) {
    throw fileError;
  }

  return { fields, files };
}

function validateEnquiry(fields) {
  const name = typeof fields.name === "string" ? fields.name.trim() : "";

  const mobile = typeof fields.mobile === "string" ? fields.mobile.trim() : "";

  const address =
    typeof fields.address === "string" ? fields.address.trim() : "";

  const medicineList =
    typeof fields.medicineList === "string" ? fields.medicineList.trim() : "";

  const message =
    typeof fields.message === "string" ? fields.message.trim() : "";

  if (name.length < 1 || name.length > 80) {
    throw requestError(400, "Name must be between 1 and 80 characters.");
  }

  if (!/^\d{10}$/.test(mobile)) {
    throw requestError(400, "Enter a valid 10-digit mobile number.");
  }

  if (address.length < 5 || address.length > 500) {
    throw requestError(400, "Enter a valid delivery address.");
  }

  if (medicineList.length < 1 || medicineList.length > 3000) {
    throw requestError(400, "Enter your medicine requirements.");
  }

  if (message.length > 1200) {
    throw requestError(400, "Instructions must be 1200 characters or less.");
  }

  return {
    name,
    mobile,
    address,
    medicineList,
    message,
  };
}

// Dashboard statistics from Supabase.
async function getStats() {
  const { data, error } = await supabase.from("enquiries").select("status");

  if (error) throw error;

  const counts = {
    New: 0,
    Pending: 0,
    Completed: 0,
  };

  for (const row of data || []) {
    if (Object.hasOwn(counts, row.status)) {
      counts[row.status]++;
    }
  }

  return {
    total: data.length,
    new: counts.New,
    pending: counts.Pending,
    completed: counts.Completed,
  };
}

// Fetch orders and their document information.
async function getEnquiries() {
  const { data: orders, error } = await supabase
    .from("enquiries")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) throw error;

  const ids = (orders || []).map((order) => order.id);
  let documents = [];

  if (ids.length > 0) {
    const result = await supabase
      .from("enquiry_documents")
      .select("id, enquiry_id, original_name, mime_type, file_size")
      .in("enquiry_id", ids);

    if (result.error) throw result.error;
    documents = result.data || [];
  }

  const documentsByOrder = new Map();

  for (const doc of documents) {
    if (!documentsByOrder.has(doc.enquiry_id)) {
      documentsByOrder.set(doc.enquiry_id, []);
    }

    documentsByOrder.get(doc.enquiry_id).push({
      id: doc.id,
      originalName: doc.original_name,
      mimeType: doc.mime_type,
      fileSize: doc.file_size,
    });
  }

  const enquiries = (orders || []).map((order) => ({
    id: order.id,
    name: order.name,
    mobile: order.mobile,
    address: order.address,
    medicineList: order.medicine_list,
    message: order.message || "",
    documents: documentsByOrder.get(order.id) || [],
    baseAmount: order.base_amount,
    additionalAmount: order.additional_amount,
    totalAmount: order.total_amount,
    paymentStatus: order.payment_status,
    paymentId: order.payment_id,
    paymentOrderId: order.payment_order_id,
    status: order.status,
    createdAt: order.created_at,
  }));

  return {
    enquiries,
    stats: await getStats(),
  };
}

// Upload documents to private Supabase Storage.
async function uploadDocuments(enquiryId, files) {
  const uploadedPaths = [];

  try {
    for (const file of files) {
      const storagePath = `enquiries/${enquiryId}/${crypto.randomUUID()}${file.extension}`;

      const { error: uploadError } = await supabase.storage
        .from(storageBucket)
        .upload(storagePath, file.buffer, {
          contentType: file.mimeType,
          upsert: false,
        });

      if (uploadError) throw uploadError;

      uploadedPaths.push(storagePath);

      const { error: insertError } = await supabase
        .from("enquiry_documents")
        .insert({
          enquiry_id: enquiryId,
          storage_path: storagePath,
          original_name: file.originalName,
          mime_type: file.mimeType,
          file_size: file.size,
        });

      if (insertError) throw insertError;
    }

    return uploadedPaths;
  } catch (error) {
    if (uploadedPaths.length > 0) {
      await supabase.storage.from(storageBucket).remove(uploadedPaths);
    }

    throw error;
  }
}

async function handleApi(request, response, url) {
  // ADMIN SESSION CHECK
  if (request.method === "GET" && url.pathname === "/api/session") {
    sendJson(response, 200, {
      authenticated: Boolean(getSession(request)),
    });

    return;
  }

  // ADMIN LOGIN
  if (request.method === "POST" && url.pathname === "/api/login") {
    if (!checkSameOrigin(request, response)) return;

    const ip = request.socket.remoteAddress || "unknown";
    const attempt = getLoginAttempt(ip);

    if (attempt && attempt.count >= 5) {
      sendJson(response, 429, {
        error: "Too many sign-in attempts. Try again in 15 minutes.",
      });

      return;
    }

    const body = await readJson(request);

    const supplied = typeof body.password === "string" ? body.password : "";

    const suppliedHash = crypto.scryptSync(supplied, passwordSalt, 64);

    if (!crypto.timingSafeEqual(suppliedHash, expectedPasswordHash)) {
      const current = attempt || {
        count: 0,
        resetAt: Date.now() + 15 * 60 * 1000,
      };

      current.count++;
      loginAttempts.set(ip, current);

      sendJson(response, 401, {
        error: "The password is incorrect.",
      });

      return;
    }

    loginAttempts.delete(ip);

    const token = crypto.randomBytes(32).toString("base64url");

    sessions.set(token, Date.now() + sessionDurationMs);

    const cookie = [
      `md_admin=${encodeURIComponent(token)}`,
      "HttpOnly",
      "SameSite=Strict",
      "Path=/",
      `Max-Age=${Math.floor(sessionDurationMs / 1000)}`,
    ];

    if (
      request.socket.encrypted ||
      request.headers["x-forwarded-proto"] === "https"
    ) {
      cookie.push("Secure");
    }

    sendJson(
      response,
      200,
      { ok: true },
      {
        "Set-Cookie": cookie.join("; "),
      },
    );

    return;
  }

  // CUSTOMER ORDER SUBMISSION
  if (request.method === "POST" && url.pathname === "/api/enquiries") {
    if (!checkSameOrigin(request, response)) return;

    const { fields, files } = await readMultipart(request);
    const enquiry = validateEnquiry(fields);

    const { data: order, error } = await supabase
      .from("enquiries")
      .insert({
        name: enquiry.name,
        mobile: enquiry.mobile,
        address: enquiry.address,
        medicine_list: enquiry.medicineList,
        message: enquiry.message,
        base_amount: 300,
        additional_amount: 0,
        total_amount: 300,
        payment_status: "Unpaid",
        status: "New",
      })
      .select("id")
      .single();

    if (error) throw error;

    try {
      await uploadDocuments(order.id, files);
    } catch (uploadError) {
      await supabase.from("enquiries").delete().eq("id", order.id);

      throw uploadError;
    }

    sendJson(response, 201, {
      ok: true,
      id: order.id,
      totalAmount: 300,
      paymentStatus: "Unpaid",
    });

    return;
  }

  // ADMIN LOGOUT
  if (request.method === "POST" && url.pathname === "/api/logout") {
    if (!checkSameOrigin(request, response)) return;

    const token = getCookie(request, "md_admin");
    sessions.delete(token);

    sendJson(
      response,
      200,
      { ok: true },
      {
        "Set-Cookie": "md_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
      },
    );

    return;
  }

  // ADMIN: FETCH ORDERS
  if (request.method === "GET" && url.pathname === "/api/enquiries") {
    if (!requireSession(request, response)) return;

    sendJson(response, 200, await getEnquiries());

    return;
  }

  // ADMIN: OPEN A PRIVATE DOCUMENT
  const documentMatch = url.pathname.match(
    /^\/api\/enquiries\/(\d+)\/documents\/(\d+)$/,
  );

  if (request.method === "GET" && documentMatch) {
    if (!requireSession(request, response)) return;

    const enquiryId = Number(documentMatch[1]);
    const documentId = Number(documentMatch[2]);

    const { data: document, error } = await supabase
      .from("enquiry_documents")
      .select("storage_path")
      .eq("id", documentId)
      .eq("enquiry_id", enquiryId)
      .maybeSingle();

    if (error) throw error;

    if (!document) {
      throw requestError(404, "Document not found.");
    }

    const { data, error: signedUrlError } = await supabase.storage
      .from(storageBucket)
      .createSignedUrl(document.storage_path, 60);

    if (signedUrlError) throw signedUrlError;

    response.writeHead(302, {
      Location: data.signedUrl,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });

    response.end();
    return;
  }

  // ADMIN: UPDATE ORDER STATUS
  const match = url.pathname.match(/^\/api\/enquiries\/(\d+)$/);

  if (request.method === "PATCH" && match) {
    if (!checkSameOrigin(request, response)) return;
    if (!requireSession(request, response)) return;

    const id = Number(match[1]);
    const body = await readJson(request);

    if (!allowedStatuses.has(body.status)) {
      throw requestError(400, "Choose a valid order status.");
    }

    const { data, error } = await supabase
      .from("enquiries")
      .update({ status: body.status })
      .eq("id", id)
      .select("id");

    if (error) throw error;

    if (!data || data.length === 0) {
      throw requestError(404, "Order not found.");
    }

    sendJson(response, 200, { ok: true });
    return;
  }

  sendJson(response, 404, {
    error: "API endpoint not found.",
  });
}

async function handleRequest(request, response) {
  try {
    const url = new URL(
      request.url,
      `http://${request.headers.host || "localhost"}`,
    );

    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(
        response,
        405,
        {
          error: "Method not allowed.",
        },
        {
          Allow: "GET, HEAD",
        },
      );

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
        error: "Page not found.",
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
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://pyyuewwgivhdbfkiqnbn.supabase.co; frame-src 'self' https://pyyuewwgivhdbfkiqnbn.supabase.co; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'",
    });

    response.end(request.method === "HEAD" ? undefined : content);
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
      return;
    }

    if (error.status) {
      sendJson(response, error.status, {
        error: error.message,
      });

      return;
    }

    console.error("Request failed:", error);

    sendJson(response, 500, {
      error: "The server could not complete the request.",
    });
  }
}

const server = http.createServer(handleRequest);

server.listen(port, host, () => {
  console.log(`Medicine Dost server running on port ${port}`);
  console.log(`Host: ${host}`);
  console.log("Database: Supabase PostgreSQL");
  console.log(`Private storage bucket: ${storageBucket}`);
});

// CLEAN EXPIRED SESSIONS AND LOGIN ATTEMPTS
setInterval(() => {
  const now = Date.now();

  for (const [token, expiresAt] of sessions) {
    if (expiresAt <= now) sessions.delete(token);
  }

  for (const [ip, attempt] of loginAttempts) {
    if (attempt.resetAt <= now) loginAttempts.delete(ip);
  }
}, 60 * 1000).unref();

// CLOSE SERVER SAFELY
function shutdown() {
  server.close(() => {
    console.log("Medicine Dost server stopped.");
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
