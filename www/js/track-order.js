const API_BASE_URL = window.API_BASE_URL || "http://10.147.42.29:5000";

const loggedInUser = JSON.parse(
    localStorage.getItem("campusBiteUser")
);

const CUSTOMER_ID = loggedInUser ? loggedInUser.user_id : null;

let isLoadingOrder = false;
let lastDisplayedStatus = null;
let orderStatusPolling = null;
let pickupCountdownInterval = null;
let currentReadyAt = null;

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function updatePickupCountdown() {
    const timer = document.getElementById("pickup-countdown-time");
    const note = document.getElementById("pickup-countdown-note");

    if (!currentReadyAt) {
        return;
    }

    const readyTime = new Date(currentReadyAt).getTime();

    if (isNaN(readyTime)) {
        timer.textContent = "--:--";
        note.textContent = "Pickup time is unavailable.";
        return;
    }

    const elapsed = Date.now() - readyTime;
    const remaining = (30 * 60 * 1000) - elapsed;

    if (remaining <= 0) {
        timer.textContent = "00:00";
        note.textContent =
            "Your 30-minute pickup window has ended. Please contact the stall if needed.";

        clearInterval(pickupCountdownInterval);
        pickupCountdownInterval = null;
        return;
    }

    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);

    timer.textContent =
        `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

    note.textContent = "Please collect your order within 30 minutes.";
}


function showPickupCountdown(readyAt) {
    const card = document.getElementById("pickup-countdown-card");

    card.hidden = false;

    // Avoid restarting the timer during the 5-second API polling
    if (currentReadyAt === readyAt && pickupCountdownInterval) {
        return;
    }

    if (pickupCountdownInterval) {
        clearInterval(pickupCountdownInterval);
    }

    currentReadyAt = readyAt;

    updatePickupCountdown();

    pickupCountdownInterval = setInterval(() => {
        updatePickupCountdown();
    }, 1000);
}


// Hide the countdown when the order is no longer ready
function hidePickupCountdown() {
    document.getElementById("pickup-countdown-card").hidden = true;

    if (pickupCountdownInterval) {
        clearInterval(pickupCountdownInterval);
        pickupCountdownInterval = null;
    }

    currentReadyAt = null;
}

async function loadOrderDetails(silent = false) {
    const orderId = localStorage.getItem("selectedOrderId");
        if (!CUSTOMER_ID) {
        window.location.href = "index.html";
        return;
    }

    const stallHeader = document.getElementById("stall-header-tag");
    const statusMain = document.getElementById("status-main");
    const statusSub = document.getElementById("status-sub");
    const timelineContainer = document.getElementById("timeline-container");
    const detailsContainer = document.getElementById("order-details");

    if (!orderId) {
        statusMain.textContent = "No Order Selected";
        statusSub.textContent = "Please select an order from My Orders.";
        timelineContainer.innerHTML = "";
        detailsContainer.innerHTML = "<p>No order was selected.</p>";
        return;
    }

    // Prevent overlapping API requests
    if (isLoadingOrder) {
        return;
    }

    isLoadingOrder = true;

    try {
        const response = await fetch(
            `${API_BASE_URL}/api/orders/${orderId}?customer_id=${CUSTOMER_ID}`
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to load order.");
        }

        const order = data.order;
        const currentStatus = order.order_status.toLowerCase();

        // Show the pickup countdown only when the order is ready
        if (currentStatus === "ready") {
            if (order.ready_at) {
                showPickupCountdown(order.ready_at);
            } else {
                hidePickupCountdown();
            }
        } else {
            hidePickupCountdown();
        }

        // Update the display only when the status changes
        if (lastDisplayedStatus !== currentStatus) {
            displayOrderStatus(order);
            displayOrderTimeline(currentStatus);
            displayOrderDetails(order);

            lastDisplayedStatus = currentStatus;
        }

        stallHeader.textContent = `Stall ${order.stall_id}`;

        // Stop polling once the order reaches a final status
        const finalStatuses = [
            "completed",
            "rejected",
            "cancelled",
            "no_show"
        ];

        if (finalStatuses.includes(currentStatus)) {
            clearInterval(orderStatusPolling);
            orderStatusPolling = null;
        }

    } catch (error) {
        console.error("Error loading order:", error);

        // Only show an error message during the initial load.
        // Temporary polling errors won't replace the existing order details.
        if (!silent && lastDisplayedStatus === null) {  
            statusMain.textContent = "Unable to Load Order";
            statusSub.textContent = "Please try again later.";

            timelineContainer.innerHTML =
                "<p>Unable to load order timeline.</p>";

            detailsContainer.innerHTML =
                "<p>Unable to load order details.</p>";
        }

    } finally {
        isLoadingOrder = false;
    }
}


// Display the current order status
function displayOrderStatus(order) {
    const statusMain = document.getElementById("status-main");
    const statusSub = document.getElementById("status-sub");
    const statusBanner = document.getElementById("status-banner");

    const status = order.order_status.toLowerCase();

    const statusMessages = {
        pending: {
            title: "Status: Pending",
            description: "Waiting for the vendor to accept your order."
        },
        accepted: {
            title: "Status: Accepted",
            description: "Your order has been accepted by the vendor."
        },
        preparing: {
            title: "Status: Preparing",
            description: "The vendor is preparing your food."
        },
        ready: {
            title: "Ready for Pickup!",
            description: "Your order is ready. Please proceed to the stall."
        },
        completed: {
            title: "Order Completed",
            description: "Your order has been successfully picked up."
        },
        rejected: {
            title: "Order Rejected",
            description: "The vendor was unable to accept your order."
        },
        cancelled: {
            title: "Order Cancelled",
            description: "This order has been cancelled."
        },
        no_show: {
            title: "Marked as No-Show",
            description: "This order was marked as not picked up."
        }
    };

    const currentStatus = statusMessages[status] || {
        title: "Unknown Status",
        description: "Please contact the stall for assistance."
    };

    // Change the existing status banner background
    statusBanner.classList.remove(
        "status-pending",
        "status-accepted",
        "status-preparing",
        "status-ready",
        "status-completed",
        "status-rejected",
        "status-cancelled",
        "status-no-show"
    );

    statusBanner.classList.add(`status-${status.replace("_", "-")}`);

    statusMain.textContent = currentStatus.title;
    statusSub.textContent = currentStatus.description;
}


// Display the order timeline
function displayOrderTimeline(status) {
    const container = document.getElementById("timeline-container");

    const steps = [
        "Order Submitted",
        "Accepted by Vendor",
        "Preparing Food",
        "Ready for Pickup"
    ];

    const progress = {
        pending: { completed: 1, active: 1 },
        accepted: { completed: 2, active: 2 },
        preparing: { completed: 2, active: 2 },
        ready: { completed: 3, active: 3 },
        completed: { completed: 4, active: -1 },
        rejected: { completed: 1, active: -1 },
        cancelled: { completed: 1, active: -1 },
        no_show: { completed: 1, active: -1 }
    };

    const currentProgress = progress[status] || {
        completed: 1,
        active: -1
    };

    container.innerHTML = "";

    steps.forEach((step, index) => {
        let state = "pending";

        if (index < currentProgress.completed) {
            state = "completed";
        } else if (index === currentProgress.active) {
            state = "in-progress";
        }

        const timelineItem = document.createElement("div");
        timelineItem.className = `timeline-item ${state}`;

        const icon = state === "completed"
            ? '<i class="fa-solid fa-check"></i>'
            : state === "in-progress"
                ? '<i class="fa-solid fa-minus"></i>'
                : "";

        const iconClass = state === "completed"
            ? "check"
            : state === "in-progress"
                ? "minus"
                : "square";

        timelineItem.innerHTML = `
            <div class="timeline-icon-col">
                <span class="icon-box ${iconClass}">
                    ${icon}
                </span>

                ${index !== steps.length - 1
                    ? '<span class="timeline-line"></span>'
                    : ''
                }
            </div>

            <div class="timeline-info">
                <span class="timeline-label">${step}</span>
                ${state === "in-progress"
                    ? '<span class="timeline-status">In Progress</span>'
                    : state === "pending"
                        ? '<span class="timeline-status">Pending</span>'
                        : '<span class="timeline-status">Completed</span>'
                }
            </div>
        `;

        container.appendChild(timelineItem);
    });

    if (["rejected", "cancelled", "no_show"].includes(status)) {
        const notice = document.createElement("p");
        notice.className = "orders-message";
        notice.textContent =
            `Order status: ${status.replace("_", " ")}.`;
        container.appendChild(notice);
    }
}


// Display the actual order details
function displayOrderDetails(order) {
    const container = document.getElementById("order-details");

    const itemsHTML = order.items.map(item => `
        <p>
            <strong>${item.quantity}x</strong>
            ${escapeHTML(item.item_name)}
            - P ${(item.price * item.quantity).toFixed(2)}
        </p>
    `).join("");

    container.innerHTML = `
        <p><strong>Stall:</strong> ${escapeHTML(order.stall_name)}</p>

        <p><strong>Customer:</strong> ${escapeHTML(order.username)}</p>

        <p><strong>Items:</strong></p>
        ${itemsHTML}

        <p><strong>Subtotal:</strong> P ${order.subtotal.toFixed(2)}</p>

        <p><strong>Service Fee:</strong> P ${order.service_fee.toFixed(2)}</p>

        <p><strong>Total:</strong> P ${order.total_amount.toFixed(2)}</p>

        <p><strong>Payment Method:</strong>
            ${escapeHTML(order.payment_method.toUpperCase())}
        </p>

        <p><strong>Payment Status:</strong>
            ${escapeHTML(order.payment_status.toUpperCase())}
        </p>

        <br>

        <p><strong>Order ID:</strong> ${order.order_id}</p>
    `;
}

document.addEventListener("DOMContentLoaded", () => {

    // Load order details immediately
    loadOrderDetails();

    // Automatic checking of status updates every 5 seconds
    orderStatusPolling = setInterval(() => {
        loadOrderDetails(true);
    }, 5000);

});