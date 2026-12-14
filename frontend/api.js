export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

async function request(path, options = {}) {
  const config = {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  };

  const response = await fetch(path, config);
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = { success: false, error: "Invalid server response." };
  }

  if (!response.ok || payload.success === false) {
    throw new ApiError(payload.error || "Request failed.", response.status, payload);
  }
  return payload;
}

export const api = {
  health: () => request("/api/health"),
  dashboard: () => request("/api/dashboard"),
  books: (search = "") => request(`/api/books?search=${encodeURIComponent(search)}`),
  bookAvailability: (id) => request(`/api/books/${id}/availability`),
  members: () => request("/api/members"),
  loans: () => request("/api/loans"),
  reservations: (bookId) =>
    request(`/api/reservations${bookId ? `?book_id=${encodeURIComponent(bookId)}` : ""}`),
  audit: (limit = 100) => request(`/api/audit?limit=${encodeURIComponent(limit)}`),
  addBook: (payload) => request("/api/books", { method: "POST", body: JSON.stringify(payload) }),
  addMember: (payload) => request("/api/members", { method: "POST", body: JSON.stringify(payload) }),
  issueBook: (payload) => request("/api/loans", { method: "POST", body: JSON.stringify(payload) }),
  returnBook: (payload) => request("/api/returns", { method: "POST", body: JSON.stringify(payload) }),
  reserveBook: (payload) => request("/api/reservations", { method: "POST", body: JSON.stringify(payload) }),
  cancelReservation: (reservationId, payload) =>
    request(`/api/reservations/${reservationId}/cancel`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
