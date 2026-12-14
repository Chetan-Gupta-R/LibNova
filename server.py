"""Lightweight HTTP API and static frontend server for LibNova."""

import json
from datetime import date
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import database
import services


ROOT = Path(__file__).resolve().parent
FRONTEND_DIR = ROOT / "frontend"


def rows_as_dicts(rows):
    return [dict(row) for row in rows]


def require_int(value, field):
    try:
        parsed = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{field} must be an integer.") from exc
    return parsed


def parse_today(value):
    if not value:
        return None
    if not isinstance(value, str):
        raise ValueError("today must be an ISO date string.")
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise ValueError("today must use YYYY-MM-DD format.") from exc


class LibNovaHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(FRONTEND_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def json_response(self, payload, status=HTTPStatus.OK):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length == 0:
            return {}
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except json.JSONDecodeError as exc:
            raise ValueError("Request body must be valid JSON.") from exc

    def route_error(self, exc):
        status = HTTPStatus.BAD_REQUEST
        if isinstance(exc, services.ServiceError):
            status = HTTPStatus.UNPROCESSABLE_ENTITY
        elif isinstance(exc, ValueError):
            status = HTTPStatus.BAD_REQUEST
        else:
            status = HTTPStatus.INTERNAL_SERVER_ERROR
        self.json_response({"success": False, "error": str(exc)}, status)

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        try:
            if path == "/api/books":
                rows = services.list_books(query.get("search", [""])[0])
                self.json_response({"success": True, "items": rows_as_dicts(rows)})
                return

            if path.startswith("/api/books/") and path.endswith("/availability"):
                book_id = require_int(path.split("/")[-2], "book_id")
                self.json_response(
                    {"success": True, "item": services.get_book_availability(book_id)}
                )
                return

            if path == "/api/members":
                with services.read_connection() as conn:
                    rows = conn.execute(
                        "SELECT * FROM members ORDER BY full_name"
                    ).fetchall()
                self.json_response({"success": True, "items": rows_as_dicts(rows)})
                return

            if path == "/api/loans":
                rows = services.list_active_loans()
                self.json_response({"success": True, "items": rows_as_dicts(rows)})
                return

            if path == "/api/reservations":
                book_id = query.get("book_id", [None])[0]
                book_id = require_int(book_id, "book_id") if book_id else None
                rows = services.list_reservations(book_id)
                self.json_response({"success": True, "items": rows_as_dicts(rows)})
                return

            if path == "/api/audit":
                limit = require_int(query.get("limit", ["100"])[0], "limit")
                rows = services.list_audit_logs(limit)
                self.json_response({"success": True, "items": rows_as_dicts(rows)})
                return

            if path == "/api/dashboard":
                books = rows_as_dicts(services.list_books())
                loans = rows_as_dicts(services.list_active_loans())
                reservations = rows_as_dicts(services.list_reservations())
                with services.read_connection() as conn:
                    members = conn.execute(
                        "SELECT * FROM members ORDER BY full_name"
                    ).fetchall()
                    loan_rows = conn.execute(
                        "SELECT * FROM loans ORDER BY id DESC"
                    ).fetchall()

                self.json_response({
                    "success": True,
                    "item": {
                        "books": books,
                        "members": rows_as_dicts(members),
                        "activeLoans": loans,
                        "reservations": reservations,
                        "loans": rows_as_dicts(loan_rows),
                    },
                })
                return

            if path == "/api/health":
                self.json_response({"success": True, "status": "ok"})
                return

            if path.startswith("/api/"):
                self.json_response(
                    {"success": False, "error": "API route not found."},
                    HTTPStatus.NOT_FOUND,
                )
                return

            super().do_GET()
        except Exception as exc:
            self.route_error(exc)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            payload = self.read_json()

            if path == "/api/books":
                book_id = services.add_book(
                    title=payload["title"],
                    author=payload["author"],
                    category=payload["category"],
                    total_copies=payload.get("total_copies", 1),
                    isbn=payload.get("isbn"),
                    publisher=payload.get("publisher"),
                    publication_year=payload.get("publication_year"),
                )
                self.json_response(
                    {"success": True, "item": {"id": book_id}},
                    HTTPStatus.CREATED,
                )
                return

            if path == "/api/members":
                member_id = services.add_member(
                    member_code=payload["member_code"],
                    full_name=payload["full_name"],
                    email=payload.get("email"),
                    department=payload.get("department"),
                )
                self.json_response(
                    {"success": True, "item": {"id": member_id}},
                    HTTPStatus.CREATED,
                )
                return

            if path == "/api/loans":
                result = services.issue_book(
                    require_int(payload["book_id"], "book_id"),
                    require_int(payload["member_id"], "member_id"),
                    parse_today(payload.get("today")),
                )
                self.json_response(result, HTTPStatus.CREATED)
                return

            if path == "/api/returns":
                today = payload.get("today")
                result = services.return_book(
                    require_int(payload["loan_id"], "loan_id"),
                    parse_today(today),
                )
                self.json_response(result)
                return

            if path == "/api/reservations":
                result = services.reserve_book(
                    require_int(payload["book_id"], "book_id"),
                    require_int(payload["member_id"], "member_id"),
                    parse_today(payload.get("today")),
                )
                self.json_response(result, HTTPStatus.CREATED)
                return

            if path.startswith("/api/reservations/") and path.endswith("/cancel"):
                reservation_id = require_int(path.split("/")[-2], "reservation_id")
                result = services.cancel_reservation(
                    reservation_id,
                    require_int(payload["member_id"], "member_id"),
                )
                self.json_response(result)
                return

            self.json_response(
                {"success": False, "error": "API route not found."},
                HTTPStatus.NOT_FOUND,
            )
        except Exception as exc:
            self.route_error(exc)


def run(host="127.0.0.1", port=8080):
    database.initialize_database()
    server = ThreadingHTTPServer((host, port), LibNovaHandler)
    print(f"LibNova running at http://{host}:{port}")
    server.serve_forever()


if __name__ == "__main__":
    run()
