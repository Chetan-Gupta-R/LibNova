import { api, ApiError } from "./api.js";
import { createScene } from "./scene.js";

const state = {
  view: "overview",
  dashboard: null,
};

const root = document.querySelector("#view-root");
const toastRegion = document.querySelector("#toast-region");
const modalBackdrop = document.querySelector("#modal-backdrop");
const modalTitle = document.querySelector("#modal-title");
const modalBody = document.querySelector("#modal-body");

document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
}).format(new Date());

const scene = createScene(document.querySelector("#bg-canvas"));

function emitRequestState(status) {
  dispatchEvent(new CustomEvent("libnova-request-state", { detail: status }));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function toast(message, type = "success") {
  const element = document.createElement("div");
  element.className = `toast ${type}`;
  element.textContent = message;
  toastRegion.append(element);
  setTimeout(() => element.remove(), 4200);
}

async function runRequest(label, operation) {
  emitRequestState("loading");
  toast(label, "loading");
  try {
    const result = await operation();
    emitRequestState("success");
    toast(result.message || "Operation completed.", "success");
    await refresh();
    return result;
  } catch (error) {
    emitRequestState("error");
    const message = error instanceof ApiError ? error.message : "An unexpected error occurred.";
    toast(message, "error");
    throw error;
  }
}

function table(headers, rows) {
  if (!rows.length) {
    return '<div class="empty-state"><div>No records found.</div></div>';
  }
  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead>
        <tbody>
          ${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function metric(label, value, note) {
  return `
    <article class="card metric-card" data-tilt>
      <span class="metric-label">${escapeHtml(label)}</span>
      <strong class="metric-value">${escapeHtml(value)}</strong>
      <span class="metric-note">${escapeHtml(note)}</span>
    </article>
  `;
}

function viewHeader(kicker, title, description) {
  return `
    <header class="view-header">
      <div>
        <div class="eyebrow">${escapeHtml(kicker)}</div>
        <h1>${escapeHtml(title)}</h1>
        <p>${escapeHtml(description)}</p>
      </div>
    </header>
  `;
}

async function refresh() {
  root.innerHTML = `
    <div class="skeleton-grid">
      ${Array.from({ length: 4 }, () => '<div class="skeleton"></div>').join("")}
    </div>
  `;
  try {
    const [dashboard] = await Promise.all([api.dashboard()]);
    state.dashboard = dashboard.item;
    emitRequestState("success");
  } catch (error) {
    emitRequestState("error");
    toast(error.message || "Unable to load library data.", "error");
  }
  renderView(state.view);
}

function renderView(view) {
  state.view = view;
  scene.setView(view);

  document.querySelectorAll(".nav-item").forEach((item) => {
    item.classList.toggle("active", item.dataset.view === view);
  });
  document.querySelector(".sidebar").classList.remove("open");

  const renderers = {
    overview: renderOverview,
    catalog: renderCatalog,
    members: renderMembers,
    circulation: renderCirculation,
    reservations: renderReservations,
    activity: renderActivity,
  };
  (renderers[view] || renderers.overview)();
  bindTilt();
}

function renderOverview() {
  if (!state.dashboard) {
    root.innerHTML = '<div class="empty-state">Unable to load dashboard data.</div>';
    return;
  }
  const { books, members, activeLoans, reservations, loans } = state.dashboard;
  const totalCopies = books.reduce((sum, book) => sum + book.total_copies, 0);
  const availableCopies = books.reduce((sum, book) => sum + book.available_copies, 0);
  const overdue = activeLoans.filter((loan) => loan.due_at < new Date().toISOString().slice(0, 10));
  const waiting = reservations.filter((reservation) => reservation.status === "WAITING").length;

  root.innerHTML = `
    ${viewHeader("Library intelligence", "Operations overview", "Live catalog, circulation, and queue health.")}
    <section class="metrics-grid">
      ${metric("Book titles", books.length, `${totalCopies} total copies`)}
      ${metric("Available", availableCopies, `${totalCopies - availableCopies} currently borrowed`)}
      ${metric("Active members", members.filter((member) => member.active === 1).length, `${members.length} registered`)}
      ${metric("Needs attention", overdue.length, `${waiting} active reservations`)}
    </section>
    <section class="content-grid">
      <article class="card section-card">
        <h2>Active circulation</h2>
        ${table(
          ["Member", "Book", "Due"],
          activeLoans.slice(0, 8).map((loan) => [
            loan.full_name,
            loan.title,
            `<span class="status-badge ${loan.due_at < new Date().toISOString().slice(0, 10) ? "overdue" : ""}">${loan.due_at}</span>`,
          ]),
        )}
      </article>
      <article class="card section-card">
        <h2>Recent activity</h2>
        ${table(
          ["Action", "Time"],
          loans.slice(0, 7).map((loan) => [
            loan.returned_at ? "Returned" : "Issued",
            loan.issued_at,
          ]),
        )}
      </article>
    </section>
  `;
}

async function renderCatalog() {
  const payload = await api.books().catch(() => ({ items: [] }));
  const books = payload.items;
  root.innerHTML = `
    ${viewHeader("Collection", "Book catalog", "Search, inspect availability, and register titles.")}
    <article class="card section-card">
      <div class="toolbar">
        <input id="catalog-search" type="search" placeholder="Search title, author, ISBN, or category" value="">
        <button class="primary-button" id="add-book-button">Add book</button>
      </div>
      <div id="catalog-table">
        ${table(
          ["Title", "Author", "Category", "Copies", "Available"],
          books.map((book) => [book.title, book.author, book.category, book.total_copies, book.available_copies]),
        )}
      </div>
    </article>
  `;

  document.querySelector("#catalog-search").addEventListener("input", async (event) => {
    try {
      const result = await api.books(event.target.value);
      document.querySelector("#catalog-table").innerHTML = table(
        ["Title", "Author", "Category", "Copies", "Available"],
        result.items.map((book) => [book.title, book.author, book.category, book.total_copies, book.available_copies]),
      );
    } catch (error) {
      toast(error.message, "error");
    }
  });
  document.querySelector("#add-book-button").addEventListener("click", openAddBook);
}

function renderMembers() {
  const members = state.dashboard?.members || [];
  root.innerHTML = `
    ${viewHeader("Community", "Members", "Register and inspect authorized library members.")}
    <article class="card section-card">
      <div class="toolbar">
        <button class="primary-button" id="add-member-button">Register member</button>
      </div>
      ${table(
        ["Member code", "Name", "Email", "Department", "Status"],
        members.map((member) => [
          member.member_code,
          member.full_name,
          member.email || "—",
          member.department || "—",
          `<span class="status-badge">${member.active === 1 ? "Active" : "Inactive"}</span>`,
        ]),
      )}
    </article>
  `;
  document.querySelector("#add-member-button").addEventListener("click", openAddMember);
}

function renderCirculation() {
  const books = state.dashboard?.books || [];
  const members = state.dashboard?.members || [];
  const loans = state.dashboard?.activeLoans || [];
  root.innerHTML = `
    ${viewHeader("Transactions", "Circulation", "Issue and return books using the existing lending rules.")}
    <section class="content-grid">
      <article class="card section-card">
        <h2>Active loans</h2>
        ${table(
          ["Loan", "Member", "Book", "Due", "Action"],
          loans.map((loan) => [
            loan.loan_id,
            loan.full_name,
            loan.title,
            loan.due_at,
            `<button class="secondary-button return-button" data-loan-id="${loan.loan_id}">Return</button>`,
          ]),
        )}
      </article>
      <article class="card section-card">
        <h2>Issue a book</h2>
        <form id="issue-form" class="form-grid">
          <div class="form-field">
            <label for="issue-book">Book</label>
            <select id="issue-book" name="book_id" required>
              ${books.map((book) => `<option value="${book.id}">${escapeHtml(book.title)}</option>`).join("")}
            </select>
          </div>
          <div class="form-field">
            <label for="issue-member">Member</label>
            <select id="issue-member" name="member_id" required>
              ${members.filter((member) => member.active === 1).map((member) =>
                `<option value="${member.id}">${escapeHtml(member.member_code)} — ${escapeHtml(member.full_name)}</option>`
              ).join("")}
            </select>
          </div>
          <div class="form-field">
            <label for="issue-date">Issue date</label>
            <input id="issue-date" name="today" type="date" value="${new Date().toISOString().slice(0, 10)}">
          </div>
          <div class="form-actions">
            <button class="primary-button" type="submit">Issue book</button>
          </div>
        </form>
      </article>
    </section>
  `;

  document.querySelector("#issue-form").onsubmit = async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await runRequest("Issuing book…", () =>
        api.issueBook({
          book_id: Number(data.get("book_id")),
          member_id: Number(data.get("member_id")),
          today: data.get("today") || undefined,
        }),
      );
    } catch {}
  };

  document.querySelectorAll(".return-button").forEach((button) => {
    button.addEventListener("click", () => openReturnModal(Number(button.dataset.loanId)));
  });
}

function renderReservations() {
  const reservations = state.dashboard?.reservations || [];
  const books = state.dashboard?.books || [];
  const members = state.dashboard?.members || [];
  root.innerHTML = `
    ${viewHeader("Queue", "Reservations", "FIFO queues for unavailable books.")}
    <section class="content-grid">
      <article class="card section-card">
        <h2>Waiting reservations</h2>
        ${table(
          ["Book", "Member", "Created", "Status", "Action"],
          reservations.map((reservation) => [
            reservation.title,
            reservation.full_name,
            reservation.created_at,
            `<span class="status-badge waiting">${reservation.status}</span>`,
            `<button class="danger-button cancel-reservation" data-reservation-id="${reservation.id}" data-member-id="${reservation.member_id}">Cancel</button>`,
          ]),
        )}
      </article>
      <article class="card section-card">
        <h2>Create reservation</h2>
        <form id="reservation-form" class="form-grid">
          <div class="form-field">
            <label for="reservation-book">Book</label>
            <select id="reservation-book" name="book_id" required>
              ${books.filter((book) => book.available_copies <= 0).map((book) =>
                `<option value="${book.id}">${escapeHtml(book.title)}</option>`
              ).join("")}
            </select>
          </div>
          <div class="form-field">
            <label for="reservation-member">Member</label>
            <select id="reservation-member" name="member_id" required>
              ${members.filter((member) => member.active === 1).map((member) =>
                `<option value="${member.id}">${escapeHtml(member.member_code)} — ${escapeHtml(member.full_name)}</option>`
              ).join("")}
            </select>
          </div>
          <div class="form-actions">
            <button class="primary-button" type="submit">Reserve</button>
          </div>
        </form>
      </article>
    </section>
  `;

  document.querySelector("#reservation-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await runRequest("Creating reservation…", () =>
        api.reserveBook({
          book_id: Number(data.get("book_id")),
          member_id: Number(data.get("member_id")),
        }),
      );
    } catch {}
  });

  document.querySelectorAll(".cancel-reservation").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await runRequest("Cancelling reservation…", () =>
          api.cancelReservation(Number(button.dataset.reservationId), {
            member_id: Number(button.dataset.memberId),
          }),
        );
      } catch {}
    });
  });
}

async function renderActivity() {
  let logs = [];
  try {
    const payload = await api.audit(100);
    logs = payload.items;
  } catch (error) {
    toast(error.message, "error");
  }
  root.innerHTML = `
    ${viewHeader("Audit", "Activity log", "Recent transaction and administration events.")}
    <article class="card section-card">
      ${table(
        ["ID", "Action", "Entity", "Entity ID", "Details", "Timestamp"],
        logs.map((log) => [log.id, log.action, log.entity_type, log.entity_id ?? "—", log.details || "—", log.created_at]),
      )}
    </article>
  `;
}

function openModal(title, body) {
  modalTitle.textContent = title;
  modalBody.innerHTML = body;
  modalBackdrop.hidden = false;
  modalBody.querySelector("input, select, button")?.focus();
}

function closeModal() {
  modalBackdrop.hidden = true;
  modalBody.innerHTML = "";
}

function openAddBook() {
  openModal("Register a book", `
    <form id="add-book-form" class="form-grid">
      <div class="form-field"><label>Title</label><input name="title" required></div>
      <div class="form-field"><label>Author</label><input name="author" required></div>
      <div class="form-field"><label>Category</label><input name="category" required></div>
      <div class="form-field"><label>Total copies</label><input name="total_copies" type="number" min="0" value="1"></div>
      <div class="form-field"><label>ISBN</label><input name="isbn"></div>
      <div class="form-field"><label>Publisher</label><input name="publisher"></div>
      <div class="form-field"><label>Publication year</label><input name="publication_year" type="number" min="1" max="9999"></div>
      <div class="form-actions" style="grid-column:1/-1">
        <button class="secondary-button" type="button" data-close-modal>Cancel</button>
        <button class="primary-button" type="submit">Add book</button>
      </div>
    </form>
  `);
  bindModalClose();
  document.querySelector("#add-book-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const publicationYear = data.get("publication_year");
    try {
      await runRequest("Adding book…", () =>
        api.addBook({
          title: data.get("title"),
          author: data.get("author"),
          category: data.get("category"),
          total_copies: Number(data.get("total_copies")),
          isbn: data.get("isbn") || null,
          publisher: data.get("publisher") || null,
          publication_year: publicationYear ? Number(publicationYear) : null,
        }),
      );
      closeModal();
    } catch {}
  });
}

function openAddMember() {
  openModal("Register a member", `
    <form id="add-member-form" class="form-grid">
      <div class="form-field"><label>Member code</label><input name="member_code" required></div>
      <div class="form-field"><label>Full name</label><input name="full_name" required></div>
      <div class="form-field"><label>Email</label><input name="email" type="email"></div>
      <div class="form-field"><label>Department</label><input name="department"></div>
      <div class="form-actions" style="grid-column:1/-1">
        <button class="secondary-button" type="button" data-close-modal>Cancel</button>
        <button class="primary-button" type="submit">Register member</button>
      </div>
    </form>
  `);
  bindModalClose();
  document.querySelector("#add-member-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await runRequest("Registering member…", () =>
        api.addMember({
          member_code: data.get("member_code"),
          full_name: data.get("full_name"),
          email: data.get("email") || null,
          department: data.get("department") || null,
        }),
      );
      closeModal();
    } catch {}
  });
}

function openReturnModal(loanId) {
  openModal("Return this loan", `
    <form id="return-form">
      <div class="form-field">
        <label>Return date</label>
        <input name="today" type="date" value="${new Date().toISOString().slice(0, 10)}">
      </div>
      <div class="form-actions">
        <button class="secondary-button" type="button" data-close-modal>Cancel</button>
        <button class="primary-button" type="submit">Complete return</button>
      </div>
    </form>
  `);
  bindModalClose();
  document.querySelector("#return-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      await runRequest("Processing return…", () =>
        api.returnBook({
          loan_id: loanId,
          today: data.get("today") || undefined,
        }),
      );
      closeModal();
    } catch {}
  });
}

function bindModalClose() {
  modalBody.querySelectorAll("[data-close-modal]").forEach((button) =>
    button.addEventListener("click", closeModal),
  );
}

document.querySelector("#modal-close").addEventListener("click", closeModal);
modalBackdrop.addEventListener("click", (event) => {
  if (event.target === modalBackdrop) closeModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeModal();
});

document.querySelectorAll(".nav-item").forEach((button) => {
  button.addEventListener("click", () => renderView(button.dataset.view));
});

document.querySelector(".brand").addEventListener("click", (event) => {
  event.preventDefault();
  renderView("overview");
});

document.querySelector("#refresh-button").addEventListener("click", refresh);
document.querySelector("#menu-button").addEventListener("click", () => {
  document.querySelector(".sidebar").classList.toggle("open");
});

function bindTilt() {
  if (matchMedia("(pointer: coarse)").matches) return;
  document.querySelectorAll("[data-tilt]").forEach((card) => {
    card.addEventListener("pointermove", (event) => {
      const rect = card.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      card.style.transform = `perspective(800px) rotateX(${y * -4}deg) rotateY(${x * 5}deg) translateY(-3px)`;
    });
    card.addEventListener("pointerleave", () => {
      card.style.transform = "";
    });
  });
}

refresh();
