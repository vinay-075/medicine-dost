
document.getElementById("enquiryForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const form = this;
    const button = form.querySelector('button[type="submit"]');
    const result = document.getElementById("result");

    // Customer details
    const name = document.getElementById("customerName").value.trim();
    const mobile = document.getElementById("mobile").value.trim();
    const address = document.getElementById("address").value.trim();
    const medicineList = document.getElementById("medicineList").value.trim();
    const message = document.getElementById("message").value.trim();
    const documents = document.getElementById("documents").files;

    // Basic validation
    if (!name || !address || !medicineList) {
        result.classList.add("error");
        result.textContent = "Please fill in all required fields.";
        return;
    }

    if (!/^[0-9]{10}$/.test(mobile)) {
        result.classList.add("error");
        result.textContent = "Please enter a valid 10-digit mobile number.";
        return;
    }

    // Document validation
    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf"
    ];

    const maxFileSize = 5 * 1024 * 1024; // 5 MB per file
    const maxFiles = 5;

    if (documents.length > maxFiles) {
        result.classList.add("error");
        result.textContent = "You can upload a maximum of 5 documents.";
        return;
    }

    for (const file of documents) {
        if (!allowedTypes.includes(file.type)) {
            result.classList.add("error");
            result.textContent = "Only JPG, PNG, WEBP and PDF files are allowed.";
            return;
        }

        if (file.size > maxFileSize) {
            result.classList.add("error");
            result.textContent = "Each document must be smaller than 5 MB.";
            return;
        }
    }

    // Prepare multipart form data
    const formData = new FormData();

    formData.append("name", name);
    formData.append("mobile", mobile);
    formData.append("address", address);
    formData.append("medicineList", medicineList);
    formData.append("message", message);

    for (const file of documents) {
        formData.append("documents", file);
    }

    button.disabled = true;
    result.classList.remove("error");
    result.textContent = "Submitting your medicine request...";

    try {
        const response = await fetch("/api/enquiries", {
            method: "POST",
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Your request could not be submitted.");
        }

        result.textContent =
            `Thank you ${name}! Your medicine request has been received.`;

        form.reset();

    } catch (error) {
        result.classList.add("error");

        result.textContent = error instanceof TypeError
            ? "Unable to connect. Please try again later."
            : error.message;

    } finally {
        button.disabled = false;
    }
});
