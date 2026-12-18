
const loginShell = document.getElementById("loginShell");
const appShell = document.getElementById("appShell");
const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");
const pageMessage = document.getElementById("pageMessage");
const requestList = document.getElementById("requestList");

const requests = [];

// =====================================
// TRANSLATIONS
// =====================================

const adminTranslations = {
    en: {
        unknown: "Unknown",
        notProvided: "Not provided",
        viewMedicines: "View medicines",
        noMedicineDetails: "No medicine details",
        viewInstructions: "View instructions",
        noInstructions: "No additional instructions",
        noDocuments: "No documents",
        viewDocument: "View Document",
        prescription: "Prescription",
        documentPreview: "Document preview",
        close: "✕ Close",
        unpaid: "Unpaid",
        paid: "Paid",
        new: "New",
        pending: "In progress",
        completed: "Completed",
        orderStatus: "Status for order",
        statusUpdated: "Order status updated successfully.",
        totalOrders: "orders",
        totalOrder: "order",
        noOrders: "No medicine orders have been submitted yet.",
        noMatch: "No orders match your search.",
        loginConnection: "Cannot connect to the admin service. Please try again.",
        requestError: "The request could not be completed.",
        loginError: "Login failed. Please check your password.",
        search: "Search orders...",
        all: "All",
        error: "Something went wrong. Please try again."
    },

    hi: {
        unknown: "अज्ञात",
        notProvided: "जानकारी उपलब्ध नहीं",
        viewMedicines: "दवाइयाँ देखें",
        noMedicineDetails: "दवाइयों की जानकारी उपलब्ध नहीं",
        viewInstructions: "निर्देश देखें",
        noInstructions: "कोई अतिरिक्त निर्देश नहीं",
        noDocuments: "कोई दस्तावेज नहीं",
        viewDocument: "दस्तावेज देखें",
        prescription: "प्रिस्क्रिप्शन",
        documentPreview: "दस्तावेज का प्रीव्यू",
        close: "✕ बंद करें",
        unpaid: "भुगतान बाकी",
        paid: "भुगतान हो गया",
        new: "नया",
        pending: "प्रगति में",
        completed: "पूरा हुआ",
        orderStatus: "ऑर्डर की स्थिति",
        statusUpdated: "ऑर्डर की स्थिति सफलतापूर्वक अपडेट हुई।",
        totalOrders: "ऑर्डर",
        totalOrder: "ऑर्डर",
        noOrders: "अभी तक कोई दवाई का ऑर्डर नहीं आया है।",
        noMatch: "आपकी खोज से कोई ऑर्डर नहीं मिला।",
        loginConnection: "एडमिन सर्विस से कनेक्ट नहीं हो पाया। कृपया दोबारा कोशिश करें।",
        requestError: "रिक्वेस्ट पूरी नहीं हो सकी।",
        loginError: "लॉगिन नहीं हुआ। कृपया पासवर्ड चेक करें।",
        search: "ऑर्डर खोजें...",
        all: "सभी",
        error: "कुछ गलत हो गया। कृपया दोबारा कोशिश करें।"
    }
};

function currentLanguage() {
    return window.MedicineDostPreferences?.getLanguage() || "en";
}

function t(key) {
    const language = currentLanguage();

    return adminTranslations[language]?.[key]
        || adminTranslations.en[key]
        || key;
}

// Translate common server errors while preserving unknown errors.
function translateError(message) {
    if (!message) return t("error");

    const lower = message.toLowerCase();

    if (lower.includes("cannot connect")) {
        return t("loginConnection");
    }

    if (lower.includes("could not be completed")) {
        return t("requestError");
    }

    if (
        lower.includes("invalid password") ||
        lower.includes("incorrect password") ||
        lower.includes("unauthorized")
    ) {
        return t("loginError");
    }

    return message;
}

// =====================================
// API
// =====================================

async function api(path, options = {}) {
    let response;

    try {
        response = await fetch(path, {
            ...options,
            credentials: "same-origin",
            headers: {
                ...(options.body instanceof FormData
                    ? {}
                    : options.body
                        ? { "Content-Type": "application/json" }
                        : {}),
                ...options.headers,
            },
        });
    } catch {
        throw new Error(t("loginConnection"));
    }

    const result = await response.json();

    if (!response.ok) {
        const error = new Error(
            translateError(result.error || t("requestError"))
        );

        error.status = response.status;
        throw error;
    }

    return result;
}

// =====================================
// LOGIN AND DASHBOARD
// =====================================

function showLogin(message = "") {
    appShell.hidden = true;
    loginShell.hidden = false;
    loginMessage.textContent = translateError(message);
}

function showDashboard() {
    loginShell.hidden = true;
    appShell.hidden = false;
}

function setStats(stats) {
    document.getElementById("total").textContent = stats.total;
    document.getElementById("newCount").textContent = stats.new;
    document.getElementById("pending").textContent = stats.pending;
    document.getElementById("completed").textContent = stats.completed;
}

// =====================================
// DATE FORMATTING
// =====================================

function formatDate(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return t("unknown");
    }

    const locale = currentLanguage() === "hi"
        ? "hi-IN"
        : "en-IN";

    return new Intl.DateTimeFormat(locale, {
        dateStyle: "medium",
        timeStyle: "short",
    }).format(date);
}

// =====================================
// TABLE CELLS
// =====================================

function createCell(text, className = "") {
    const cell = document.createElement("td");

    cell.textContent = text || t("notProvided");

    if (className) {
        cell.className = className;
    }

    return cell;
}

// Customer details
function createCustomerCell(item) {
    const cell = document.createElement("td");

    const name = document.createElement("span");
    name.className = "customer-name";
    name.textContent = item.name;

    const phone = document.createElement("a");
    phone.className = "customer-phone";
    phone.href = `tel:${item.mobile}`;
    phone.textContent = item.mobile;

    cell.append(name, phone);

    return cell;
}

// Medicine details
function createMedicineCell(item) {
    const cell = document.createElement("td");

    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const text = document.createElement("p");

    summary.textContent = t("viewMedicines");
    text.textContent = item.medicineList || t("noMedicineDetails");

    details.append(summary, text);
    cell.appendChild(details);

    return cell;
}

// Additional instructions
function createMessageCell(item) {
    const cell = document.createElement("td");

    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const text = document.createElement("p");

    summary.textContent = t("viewInstructions");
    text.textContent = item.message || t("noInstructions");

    details.append(summary, text);
    cell.appendChild(details);

    return cell;
}

// =====================================
// DOCUMENT PREVIEW
// =====================================

function createDocumentCell(item) {
    const cell = document.createElement("td");

    if (!Array.isArray(item.documents) || item.documents.length === 0) {
        cell.textContent = t("noDocuments");
        return cell;
    }

    item.documents.forEach((doc, index) => {
        const link = document.createElement("a");

        link.textContent = `${t("viewDocument")} ${index + 1}`;

        link.href =
            `/api/enquiries/${item.id}/documents/${encodeURIComponent(doc.id)}`;

        link.removeAttribute("target");

        link.addEventListener("click", (event) => {
            event.preventDefault();

            const dialog = document.createElement("dialog");

            dialog.style.cssText = `
                width: min(900px, 90%);
                max-height: 90vh;
                padding: 20px;
                border: none;
                border-radius: 14px;
                box-shadow: 0 15px 50px rgba(0,0,0,0.3);
            `;

            const closeButton = document.createElement("button");

            closeButton.textContent = t("close");

            closeButton.style.cssText = `
                display: block;
                margin: 0 0 15px auto;
                padding: 10px 18px;
                border: none;
                border-radius: 8px;
                background: #e8eef0;
                cursor: pointer;
            `;

            closeButton.addEventListener("click", () => dialog.close());

            dialog.appendChild(closeButton);

            const url = link.href;

            const mimeType = doc.mimeType || doc.mime_type || "";
            const fileName = doc.originalName || doc.original_name || "";

            if (
                mimeType.startsWith("image/") ||
                /\.(png|jpe?g|webp)$/i.test(fileName)
            ) {
                const image = document.createElement("img");

                image.src = url;
                image.alt = fileName || t("prescription");

                image.style.cssText = `
                    display: block;
                    max-width: 100%;
                    max-height: 75vh;
                    margin: auto;
                    object-fit: contain;
                `;

                dialog.appendChild(image);
            } else {
                const frame = document.createElement("iframe");

                frame.src = url;
                frame.title = fileName || t("documentPreview");

                frame.style.cssText = `
                    width: 100%;
                    height: 75vh;
                    border: none;
                `;

                dialog.appendChild(frame);
            }

            document.body.appendChild(dialog);

            dialog.addEventListener("close", () => dialog.remove());

            dialog.showModal();
        });

        cell.appendChild(link);

        if (index < item.documents.length - 1) {
            cell.appendChild(document.createElement("br"));
        }
    });

    return cell;
}

// =====================================
// ORDER AMOUNT
// =====================================

function createAmountCell(item) {
    const cell = document.createElement("td");

    const amount = Number(item.totalAmount);

    cell.textContent = Number.isFinite(amount)
        ? `₹${amount.toFixed(2)}`
        : "₹300.00";

    return cell;
}

// =====================================
// PAYMENT STATUS
// =====================================

function createPaymentCell(item) {
    const cell = document.createElement("td");

    const payment = document.createElement("span");

    payment.className = "assistance-tag";

    const status = item.paymentStatus || "Unpaid";

    const paymentTranslations = {
        Unpaid: "unpaid",
        Paid: "paid"
    };

    payment.textContent = paymentTranslations[status]
        ? t(paymentTranslations[status])
        : status;

    cell.appendChild(payment);

    return cell;
}

// =====================================
// ORDER STATUS
// =====================================

function createStatusCell(item) {
    const cell = document.createElement("td");

    const select = document.createElement("select");

    select.className = "status-select";

    select.setAttribute(
        "aria-label",
        `${t("orderStatus")} ${item.id}`
    );

    [
        ["New", "new"],
        ["Pending", "pending"],
        ["Completed", "completed"],
    ].forEach(([value, translationKey]) => {
        const option = document.createElement("option");

        option.value = value;
        option.textContent = t(translationKey);
        option.selected = item.status === value;

        select.appendChild(option);
    });

    select.addEventListener("change", async () => {
        const previousStatus = item.status;

        select.disabled = true;

        pageMessage.classList.remove("notice-success");
        pageMessage.textContent = "";

        try {
            await api(`/api/enquiries/${item.id}`, {
                method: "PATCH",
                body: JSON.stringify({
                    status: select.value,
                }),
            });

            await loadEnquiries();

            pageMessage.textContent = t("statusUpdated");
            pageMessage.classList.add("notice-success");

        } catch (error) {
            select.value = previousStatus;

            pageMessage.textContent = translateError(error.message);

            try {
                await loadEnquiries();
            } catch {
                // Keep the original error visible.
            }

        } finally {
            select.disabled = false;
        }
    });

    cell.appendChild(select);

    return cell;
}

// =====================================
// RENDER ORDERS
// =====================================

function renderRequests() {
    const search = document.getElementById("search")
        .value.trim().toLowerCase();

    const filter = document.getElementById("filter").value;

    const filtered = requests.filter((item) => {
        const searchable = [
            item.id,
            item.name,
            item.mobile,
            item.address,
            item.medicineList,
        ]
            .join(" ")
            .toLowerCase();

        const matchesSearch = searchable.includes(search);

        return matchesSearch &&
            (filter === "All" || item.status === filter);
    });

    requestList.replaceChildren();

    const countText = currentLanguage() === "hi"
        ? `${filtered.length} ${t("totalOrders")}`
        : `${filtered.length} ${filtered.length === 1
            ? t("totalOrder")
            : t("totalOrders")}`;

    document.getElementById("resultCount").textContent = countText;

    if (filtered.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 9;
        cell.className = "empty-cell";

        cell.textContent = requests.length === 0
            ? t("noOrders")
            : t("noMatch");

        row.appendChild(cell);
        requestList.appendChild(row);

        return;
    }

    filtered.forEach((item) => {
        const row = document.createElement("tr");

        const idCell = createCell(
            `#${String(item.id).padStart(5, "0")}`,
            "request-id"
        );

        row.appendChild(idCell);

        row.appendChild(createCustomerCell(item));

        row.appendChild(createCell(item.address, "received-date"));

        row.appendChild(createMedicineCell(item));

        row.appendChild(createDocumentCell(item));

        row.appendChild(createAmountCell(item));

        row.appendChild(createPaymentCell(item));

        row.appendChild(createCell(
            formatDate(item.createdAt),
            "received-date"
        ));

        row.appendChild(createStatusCell(item));

        requestList.appendChild(row);
    });
}

// =====================================
// LOAD ORDERS
// =====================================

async function loadEnquiries() {
    const result = await api("/api/enquiries");

    requests.splice(0, requests.length, ...result.enquiries);

    setStats(result.stats);

    renderRequests();
}

// =====================================
// LOGIN
// =====================================

loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const button = loginForm.querySelector("button");

    button.disabled = true;
    loginMessage.textContent = "";

    try {
        await api("/api/login", {
            method: "POST",
            body: JSON.stringify({
                password: document.getElementById("password").value,
            }),
        });

        await loadEnquiries();

        loginForm.reset();

        showDashboard();

    } catch (error) {
        loginMessage.textContent = translateError(error.message);

    } finally {
        button.disabled = false;
    }
});

// =====================================
// LOGOUT
// =====================================

document.getElementById("logoutButton").addEventListener("click", async () => {
    try {
        await api("/api/logout", {
            method: "POST",
        });

        showLogin();

    } catch (error) {
        pageMessage.classList.remove("notice-success");
        pageMessage.textContent = translateError(error.message);
    }
});

// =====================================
// SEARCH AND FILTER
// =====================================

document.getElementById("search").addEventListener("input", renderRequests);

document.getElementById("filter").addEventListener("change", renderRequests);

// =====================================
// SIDEBAR NAVIGATION
// =====================================

document.querySelectorAll('.sidebar .nav-link[href^="#"]')
    .forEach((link) => {
        link.addEventListener("click", () => {
            document.querySelectorAll(".sidebar .nav-link")
                .forEach((item) => {
                    item.classList.remove("active");
                });

            link.classList.add("active");
        });
    });

// =====================================
// LANGUAGE CHANGE
// =====================================

document.addEventListener("languageChanged", () => {
    const search = document.getElementById("search");

    if (search) {
        search.placeholder = t("search");
    }

    const filter = document.getElementById("filter");

    if (filter) {
        const options = {
            All: "all",
            New: "new",
            Pending: "pending",
            Completed: "completed"
        };

        Array.from(filter.options).forEach(option => {
            if (options[option.value]) {
                option.textContent = t(options[option.value]);
            }
        });
    }

    if (requests.length > 0) {
        renderRequests();
    }
});

// =====================================
// CHECK EXISTING ADMIN SESSION
// =====================================

api("/api/session")
    .then((session) => {
        if (!session.authenticated) {
            showLogin();
            return;
        }

        return loadEnquiries().then(showDashboard);
    })
    .catch((error) => {
        showLogin(error.message);
    });
