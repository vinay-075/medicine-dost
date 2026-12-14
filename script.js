
document.getElementById("enquiryForm").addEventListener("submit", async function(event) {
    event.preventDefault();

    const form = this;
    const button = form.querySelector('button[type="submit"]');
    const result = document.getElementById("result");

    const payload = {
        name: document.getElementById("customerName").value.trim(),
        mobile: document.getElementById("mobile").value.trim(),
        assistance: document.getElementById("assistance").value,
        message: document.getElementById("message").value.trim()
    };

    // Basic validation
    if (!/^[0-9]{10}$/.test(payload.mobile)) {
        result.classList.add("error");
        result.textContent = "Please enter a valid 10-digit mobile number.";
        return;
    }

    button.disabled = true;
    result.classList.remove("error");
    result.textContent = "Sending your request...";

    try {
        const response = await fetch("/api/enquiries", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || "Your request could not be sent.");
        }

        result.textContent =
            `Thank you ${payload.name}! Your request has been received.`;

        form.reset();

    } catch (error) {

        result.classList.add("error");

        result.textContent = error instanceof TypeError
            ? "Unable to connect. Please try again when the service is available."
            : error.message;

    } finally {
        button.disabled = false;
    }
});
