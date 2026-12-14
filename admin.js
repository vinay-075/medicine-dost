const loginShell = document.getElementById("loginShell");
const appShell = document.getElementById("appShell");
const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");
const pageMessage = document.getElementById("pageMessage");
const requestList = document.getElementById("requestList");
const requests = [];

async function api(path, options = {}) {
    let response;
    try {
        response = await fetch(path, {
            ...options,
            credentials: "same-origin",
            headers: {
                ...(options.body ? { "Content-Type": "application/json" } : {}),
                ...options.headers
            }
        });
    } catch {
        throw new Error("Cannot connect to the admin service. Start it with node server.js.");
    }

    const result = await response.json();
    if (!response.ok) {
        const error = new Error(result.error || "The request could not be completed.");
        error.status = response.status;
        throw error;
    }
    return result;
}

function showLogin(message = "") {
    appShell.hidden = true;
    loginShell.hidden = false;
    loginMessage.textContent = message;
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

function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Unknown";
    return new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short"
    }).format(date);
}

function renderRequests() {
    const search = document.getElementById("search").value.trim().toLowerCase();
    const filter = document.getElementById("filter").value;
    const filtered = requests.filter(item => {
        const matchesSearch = `${item.name} ${item.mobile}`.toLowerCase().includes(search);
        return matchesSearch && (filter === "All" || item.status === filter);
    });

    requestList.replaceChildren();
    document.getElementById("resultCount").textContent =
        `${filtered.length} ${filtered.length === 1 ? "request" : "requests"}`;

    if (filtered.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.className = "empty-cell";
        cell.textContent = requests.length === 0
            ? "No enquiries have been submitted yet."
            : "No enquiries match your search.";
        row.appendChild(cell);
        requestList.appendChild(row);
        return;
    }

    filtered.forEach(item => {
        const row = document.createElement("tr");
        const idCell = document.createElement("td");
        idCell.className = "request-id";
        idCell.textContent = `#${String(item.id).padStart(5, "0")}`;
        row.appendChild(idCell);

        const customerCell = document.createElement("td");
        const name = document.createElement("span");
        name.className = "customer-name";
        name.textContent = item.name;
        const phone = document.createElement("a");
        phone.className = "customer-phone";
        phone.href = `tel:${item.mobile}`;
        phone.textContent = item.mobile;
        customerCell.append(name, phone);
        row.appendChild(customerCell);

        const assistanceCell = document.createElement("td");
        const assistance = document.createElement("span");
        assistance.className = "assistance-tag";
        assistance.textContent = item.assistance;
        assistanceCell.appendChild(assistance);
        row.appendChild(assistanceCell);

        const messageCell = document.createElement("td");
        const messageDetails = document.createElement("details");
        const messageSummary = document.createElement("summary");
        const messageText = document.createElement("p");
        messageSummary.textContent = "Read message";
        messageText.textContent = item.message;
        messageDetails.append(messageSummary, messageText);
        messageCell.appendChild(messageDetails);
        row.appendChild(messageCell);

        const dateCell = document.createElement("td");
        dateCell.className = "received-date";
        dateCell.textContent = formatDate(item.createdAt);
        row.appendChild(dateCell);

        const statusCell = document.createElement("td");
        const select = document.createElement("select");
        select.className = "status-select";
        select.setAttribute("aria-label", `Status for enquiry ${item.id}`);
        [
            ["New", "New"],
            ["Pending", "In progress"],
            ["Completed", "Completed"]
        ].forEach(([value, label]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            option.selected = item.status === value;
            select.appendChild(option);
        });
        select.addEventListener("change", async () => {
            select.disabled = true;
            pageMessage.textContent = "";
            try {
                await api(`/api/enquiries/${item.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ status: select.value })
                });
                await loadEnquiries();
                pageMessage.textContent = "Enquiry status updated.";
                pageMessage.classList.add("notice-success");
            } catch (error) {
                pageMessage.classList.remove("notice-success");
                pageMessage.textContent = error.message;
                try {
                    await loadEnquiries();
                } catch (loadError) {
                    pageMessage.textContent = `${error.message} ${loadError.message}`;
                }
            }
        });
        statusCell.appendChild(select);
        row.appendChild(statusCell);
        requestList.appendChild(row);
    });
}

async function loadEnquiries() {
    const result = await api("/api/enquiries");
    requests.splice(0, requests.length, ...result.enquiries);
    setStats(result.stats);
    renderRequests();
}

loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const button = loginForm.querySelector("button");
    button.disabled = true;
    loginMessage.textContent = "";
    try {
        await api("/api/login", {
            method: "POST",
            body: JSON.stringify({ password: document.getElementById("password").value })
        });
        await loadEnquiries();
        loginForm.reset();
        showDashboard();
    } catch (error) {
        loginMessage.textContent = error.message;
    } finally {
        button.disabled = false;
    }
});

document.getElementById("logoutButton").addEventListener("click", async () => {
    try {
        await api("/api/logout", { method: "POST" });
        showLogin();
    } catch (error) {
        pageMessage.classList.remove("notice-success");
        pageMessage.textContent = error.message;
    }
});

document.getElementById("search").addEventListener("input", renderRequests);
document.getElementById("filter").addEventListener("change", renderRequests);

document.querySelectorAll('.sidebar .nav-link[href^="#"]').forEach(link => {
    link.addEventListener("click", () => {
        document.querySelectorAll(".sidebar .nav-link").forEach(item => item.classList.remove("active"));
        link.classList.add("active");
    });
});

api("/api/session")
    .then(session => {
        if (!session.authenticated) {
            showLogin();
            return;
        }
        return loadEnquiries().then(showDashboard);
    })
    .catch(error => showLogin(error.message));
