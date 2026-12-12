from __future__ import annotations

import io
import os
import random
import sqlite3
import string
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from fpdf import FPDF
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DB_PATH = (
    Path("/tmp/flight_bookings.db")
    if os.environ.get("VERCEL")
    else BASE_DIR / "flight_bookings.db"
)


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_db() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS bookings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                passenger_name TEXT NOT NULL,
                flight_date TEXT NOT NULL,
                route_id TEXT NOT NULL,
                dest_code TEXT NOT NULL DEFAULT 'LHR',
                dest_city TEXT NOT NULL DEFAULT 'London Heathrow',
                flight_no TEXT NOT NULL,
                cabin TEXT NOT NULL,
                seat_number TEXT NOT NULL,
                seat_position TEXT NOT NULL,
                boarding_group TEXT NOT NULL,
                pnr TEXT NOT NULL UNIQUE,
                eticket TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        cols = {
            row["name"]
            for row in conn.execute("PRAGMA table_info(bookings)").fetchall()
        }
        if "dest_code" not in cols:
            conn.execute("ALTER TABLE bookings ADD COLUMN dest_code TEXT NOT NULL DEFAULT 'LHR'")
        if "dest_city" not in cols:
            conn.execute("ALTER TABLE bookings ADD COLUMN dest_city TEXT NOT NULL DEFAULT 'London Heathrow'")


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="Grantley Adams International (BGI) — Flight Ticket Generator",
    version="1.2.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

AIRPORT_INFO = {
    "code": "BGI",
    "name": "Grantley Adams International Airport",
    "city": "Bridgetown",
    "parish": "Seawell, Christ Church, Barbados",
    "distance": "13 km (8 miles) southeast of Bridgetown",
    "origins": "Est. 1938 as Seawell Airport; renamed in 1976 to honor Sir Grantley Herbert Adams, Barbados's first premier.",
    "concorde": "Historic host of British Airways' supersonic Concorde, adjacent to the Barbados Concorde Experience.",
}

ROUTES = {
    "BGI-LHR": {
        "origin_code": "BGI",
        "origin_city": "Bridgetown (Seawell)",
        "dest_code": "LHR",
        "dest_city": "London Heathrow",
        "flight_no": "BA 2154",
        "aircraft": "Concorde Heritage / B777",
        "duration": "8h 25m",
        "dep_time": "17:45",
        "arr_time": "06:10+1",
        "gate": "G04",
        "terminal": "Concorde Wing",
    },
    "BGI-JFK": {
        "origin_code": "BGI",
        "origin_city": "Bridgetown (Seawell)",
        "dest_code": "JFK",
        "dest_city": "New York (JFK)",
        "flight_no": "BGI 1938",
        "aircraft": "Airbus A321neo",
        "duration": "5h 10m",
        "dep_time": "14:20",
        "arr_time": "19:30",
        "gate": "G07",
        "terminal": "Main Terminal",
    },
    "BGI-MIA": {
        "origin_code": "BGI",
        "origin_city": "Bridgetown (Seawell)",
        "dest_code": "MIA",
        "dest_city": "Miami International",
        "flight_no": "AA 1086",
        "aircraft": "Boeing 737 MAX 8",
        "duration": "3h 55m",
        "dep_time": "09:15",
        "arr_time": "13:10",
        "gate": "G02",
        "terminal": "Main Terminal",
    },
    "BGI-YYZ": {
        "origin_code": "BGI",
        "origin_city": "Bridgetown (Seawell)",
        "dest_code": "YYZ",
        "dest_city": "Toronto Pearson",
        "flight_no": "AC 965",
        "aircraft": "Boeing 787-9",
        "duration": "5h 35m",
        "dep_time": "15:50",
        "arr_time": "21:25",
        "gate": "G09",
        "terminal": "Main Terminal",
    },
    "LHR-BGI": {
        "origin_code": "LHR",
        "origin_city": "London Heathrow",
        "dest_code": "BGI",
        "dest_city": "Bridgetown (Seawell)",
        "flight_no": "BA 002",
        "aircraft": "Concorde Supersonic",
        "duration": "3h 50m",
        "dep_time": "10:30",
        "arr_time": "14:20",
        "gate": "T5-B32",
        "terminal": "Terminal 5",
    },
}

CABIN_CONFIG = {
    "Concorde Supersonic": {"rows": (1, 4), "letters": ["A", "C", "D", "F"], "group": "ZONE 1"},
    "Business Club": {"rows": (5, 10), "letters": ["A", "C", "D", "F"], "group": "ZONE 2"},
    "Economy": {"rows": (11, 34), "letters": ["A", "B", "C", "D", "E", "F"], "group": "ZONE 4"},
}


def generate_seat(cabin: str) -> dict[str, str]:
    cfg = CABIN_CONFIG.get(cabin, CABIN_CONFIG["Economy"])
    row = random.randint(cfg["rows"][0], cfg["rows"][1])
    letter = random.choice(cfg["letters"])
    seat = f"{row}{letter}"
    if letter in ("A", "F"):
        position = "Window"
    elif letter in ("C", "D"):
        position = "Aisle"
    else:
        position = "Middle"
    return {"seat": seat, "position": position, "group": cfg["group"]}


def generate_pnr() -> str:
    return "".join(random.choices(string.ascii_uppercase + string.digits, k=6))


def generate_eticket() -> str:
    return f"125-{random.randint(1000000000, 9999999999)}"


class SeatRequest(BaseModel):
    cabin: Literal["Concorde Supersonic", "Business Club", "Economy"] = "Concorde Supersonic"


class TicketRequest(BaseModel):
    passenger_name: str = Field(..., min_length=1, max_length=80)
    flight_date: str = Field(..., description="YYYY-MM-DD")
    route_id: str = Field(default="BGI-LHR")
    dest_code: str | None = Field(default=None, max_length=5)
    dest_city: str | None = Field(default=None, max_length=60)
    cabin: Literal["Concorde Supersonic", "Business Club", "Economy"] = "Concorde Supersonic"
    seat_number: str = Field(..., min_length=2, max_length=5)
    seat_position: str = Field(default="Window")
    pnr: str = Field(default_factory=generate_pnr, min_length=5, max_length=10)
    eticket: str = Field(default_factory=generate_eticket)
    boarding_group: str = Field(default="ZONE 1")


def _safe_ascii(text: str) -> str:
    return text.encode("latin-1", "replace").decode("latin-1")


class BoardingPassPDF(FPDF):
    def header(self) -> None:
        pass

    def footer(self) -> None:
        pass


def resolve_route(req: TicketRequest) -> dict:
    base_route = ROUTES.get(req.route_id)
    if not base_route:
        raise HTTPException(status_code=400, detail="Invalid route_id")
    route = dict(base_route)
    if req.dest_code and req.dest_code.strip():
        route["dest_code"] = req.dest_code.strip().upper()[:4]
    if req.dest_city and req.dest_city.strip():
        route["dest_city"] = req.dest_city.strip()[:60]
    return route


def build_ticket_pdf(req: TicketRequest) -> bytes:
    route = resolve_route(req)

    try:
        parsed_date = datetime.strptime(req.flight_date, "%Y-%m-%d").date()
        formatted_date = parsed_date.strftime("%d %b %Y").upper()
        day_name = parsed_date.strftime("%A").upper()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid flight_date format (expected YYYY-MM-DD)") from exc

    pdf = BoardingPassPDF(orientation="L", unit="mm", format=(115, 250))
    pdf.set_auto_page_break(auto=False)
    pdf.add_page()

    # Background card
    pdf.set_fill_color(248, 250, 252)
    pdf.rect(0, 0, 250, 115, style="F")

    # Top header bar (Deep Caribbean Navy)
    pdf.set_fill_color(11, 31, 58)
    pdf.rect(0, 0, 250, 22, style="F")

    # Gold accent stripe
    pdf.set_fill_color(201, 162, 39)
    pdf.rect(0, 22, 250, 1.5, style="F")

    # Header Left: Airport & Brand
    pdf.set_xy(8, 4.5)
    pdf.set_font("Helvetica", "B", 13)
    pdf.set_text_color(255, 255, 255)
    pdf.cell(140, 6, "GRANTLEY ADAMS INTERNATIONAL (BGI)", ln=False)

    pdf.set_xy(8, 11.5)
    pdf.set_font("Helvetica", "", 7.5)
    pdf.set_text_color(201, 162, 39)
    pdf.cell(150, 5, "SEAWELL, CHRIST CHURCH, BARBADOS  |  CONCORDE HERITAGE EDITION  |  EST. 1938", ln=False)

    # Header Right (Stub)
    pdf.set_xy(183, 5)
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_text_color(255, 255, 255)
    pdf.cell(60, 5, "BOARDING PASS", align="R")
    pdf.set_xy(183, 11.5)
    pdf.set_font("Helvetica", "", 7.5)
    pdf.set_text_color(180, 200, 225)
    pdf.cell(60, 5, _safe_ascii(req.cabin.upper()), align="R")

    # Perforation dashed line at x = 180
    pdf.set_draw_color(180, 190, 205)
    pdf.set_line_width(0.4)
    for y in range(25, 112, 4):
        pdf.line(180, y, 180, min(y + 2, 112))

    # --- MAIN PASS SECTION (Left: x=8..174) ---
    # Route Banner
    pdf.set_xy(10, 28)
    pdf.set_font("Helvetica", "B", 24)
    pdf.set_text_color(11, 31, 58)
    pdf.cell(35, 10, route["origin_code"])

    # Flight arrow / path
    pdf.set_xy(47, 31)
    pdf.set_font("Helvetica", "B", 10)
    pdf.set_text_color(14, 116, 144)
    pdf.cell(38, 5, f"--- {route['flight_no']} --->", align="C")

    pdf.set_xy(87, 28)
    pdf.set_font("Helvetica", "B", 24)
    pdf.set_text_color(11, 31, 58)
    pdf.cell(35, 10, route["dest_code"])

    # City subtitles
    pdf.set_xy(10, 38)
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(90, 105, 125)
    pdf.cell(45, 4, _safe_ascii(route["origin_city"]))

    pdf.set_xy(47, 38)
    pdf.set_font("Helvetica", "I", 7.5)
    pdf.set_text_color(100, 116, 139)
    pdf.cell(38, 4, _safe_ascii(route["duration"]), align="C")

    pdf.set_xy(87, 38)
    pdf.set_font("Helvetica", "", 8)
    pdf.set_text_color(90, 105, 125)
    pdf.cell(50, 4, _safe_ascii(route["dest_city"]))

    # Seat highlight box (top right of main section)
    pdf.set_fill_color(11, 31, 58)
    pdf.rect(142, 28, 32, 18, style="F")
    pdf.set_xy(142, 29.5)
    pdf.set_font("Helvetica", "B", 7)
    pdf.set_text_color(201, 162, 39)
    pdf.cell(32, 4, "SEAT", align="C")
    pdf.set_xy(142, 34)
    pdf.set_font("Helvetica", "B", 17)
    pdf.set_text_color(255, 255, 255)
    pdf.cell(32, 8, _safe_ascii(req.seat_number.upper()), align="C")
    pdf.set_xy(142, 42)
    pdf.set_font("Helvetica", "", 6.5)
    pdf.set_text_color(180, 200, 225)
    pdf.cell(32, 3.5, _safe_ascii(req.seat_position.upper()), align="C")

    # Divider
    pdf.set_draw_color(220, 226, 235)
    pdf.line(10, 49, 174, 49)

    # Passenger & Date Row
    def draw_field(x: float, y: float, label: str, value: str, val_size: int = 10.5) -> None:
        pdf.set_xy(x, y)
        pdf.set_font("Helvetica", "B", 6.5)
        pdf.set_text_color(110, 125, 145)
        pdf.cell(45, 3.5, label)
        pdf.set_xy(x, y + 3.8)
        pdf.set_font("Helvetica", "B", val_size)
        pdf.set_text_color(15, 23, 42)
        pdf.cell(55, 5, _safe_ascii(value))

    draw_field(10, 52, "PASSENGER NAME", req.passenger_name.strip().upper(), 11.5)
    draw_field(82, 52, "FLIGHT DATE", f"{formatted_date} ({day_name[:3]})", 10.5)
    draw_field(142, 52, "BOARDING", req.boarding_group.upper(), 10.5)

    # Flight Details Row
    draw_field(10, 66, "DEPARTURE / ARRIVAL", f"{route['dep_time']}  ->  {route['arr_time']}", 10)
    draw_field(82, 66, "GATE / TERMINAL", f"{route['gate']} / {route['terminal']}", 9.5)
    draw_field(142, 66, "PNR", req.pnr.upper(), 10.5)

    # Aircraft & E-Ticket Row
    draw_field(10, 80, "AIRCRAFT", route["aircraft"], 9)
    draw_field(82, 80, "E-TICKET NUMBER", req.eticket, 9)
    draw_field(142, 80, "CLASS", req.cabin, 8.5)

    # Barcode strip (Main)
    pdf.set_fill_color(15, 23, 42)
    bx = 10.0
    rng = random.Random(f"{req.pnr}-{req.seat_number}-{req.passenger_name}")
    while bx < 172:
        w = rng.choice([0.6, 1.1, 1.7, 0.8])
        gap = rng.choice([0.6, 1.0, 1.4])
        if bx + w <= 172:
            pdf.rect(bx, 94, w, 9, style="F")
        bx += w + gap

    # Heritage Footer Note
    pdf.set_xy(10, 105.5)
    pdf.set_font("Helvetica", "", 6.2)
    pdf.set_text_color(100, 116, 139)
    pdf.cell(
        164,
        4,
        "BGI: Originally Seawell Airport (1938), renamed 1976 for Sir Grantley Herbert Adams | British Airways Concorde Hub",
    )

    # --- STUB SECTION (Right: x=185..244) ---
    draw_field(185, 28, "PASSENGER", req.passenger_name.strip().upper()[:22], 9)
    draw_field(185, 41, "ROUTE", f"{route['origin_code']} -> {route['dest_code']}  ({route['flight_no']})", 9.5)
    draw_field(185, 54, "DATE", formatted_date, 9.5)
    draw_field(220, 54, "SEAT", req.seat_number.upper(), 11)
    draw_field(185, 67, "GATE", route["gate"], 9.5)
    draw_field(220, 67, "GROUP", req.boarding_group.upper(), 9)
    draw_field(185, 80, "PNR", req.pnr.upper(), 9.5)

    # Stub Barcode
    sx = 185.0
    while sx < 242:
        w = rng.choice([0.6, 1.2, 1.6])
        gap = rng.choice([0.6, 1.0])
        if sx + w <= 242:
            pdf.rect(sx, 94, w, 9, style="F")
        sx += w + gap

    pdf.set_xy(185, 105.5)
    pdf.set_font("Helvetica", "B", 6.5)
    pdf.set_text_color(14, 116, 144)
    pdf.cell(57, 4, "BGI | BARBADOS", align="R")

    buffer = io.BytesIO()
    pdf.output(buffer)
    return buffer.getvalue()


@app.get("/api/info")
def get_info() -> dict:
    return {
        "airport": AIRPORT_INFO,
        "routes": ROUTES,
        "cabins": list(CABIN_CONFIG.keys()),
        "today": date.today().isoformat(),
    }


@app.post("/api/seat")
def create_seat(req: SeatRequest) -> dict:
    return {
        **generate_seat(req.cabin),
        "pnr": generate_pnr(),
        "eticket": generate_eticket(),
    }


def save_booking(req: TicketRequest) -> dict:
    route = resolve_route(req)

    created_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    pnr = req.pnr.strip().upper()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO bookings (
                passenger_name, flight_date, route_id, dest_code, dest_city, flight_no, cabin,
                seat_number, seat_position, boarding_group, pnr, eticket, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(pnr) DO UPDATE SET
                passenger_name = excluded.passenger_name,
                flight_date = excluded.flight_date,
                route_id = excluded.route_id,
                dest_code = excluded.dest_code,
                dest_city = excluded.dest_city,
                flight_no = excluded.flight_no,
                cabin = excluded.cabin,
                seat_number = excluded.seat_number,
                seat_position = excluded.seat_position,
                boarding_group = excluded.boarding_group,
                eticket = excluded.eticket,
                created_at = excluded.created_at
            """,
            (
                req.passenger_name.strip(),
                req.flight_date,
                req.route_id,
                route["dest_code"],
                route["dest_city"],
                route["flight_no"],
                req.cabin,
                req.seat_number.strip().upper(),
                req.seat_position,
                req.boarding_group,
                pnr,
                req.eticket,
                created_at,
            ),
        )
        row = conn.execute("SELECT * FROM bookings WHERE pnr = ?", (pnr,)).fetchone()
    return dict(row)


@app.get("/api/bookings")
def list_bookings() -> list[dict]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM bookings ORDER BY id DESC LIMIT 100"
        ).fetchall()
    return [dict(r) for r in rows]


@app.get("/api/bookings/{booking_id}/pdf")
def download_saved_booking_pdf(booking_id: int) -> Response:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM bookings WHERE id = ?", (booking_id,)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Booking not found")

    req = TicketRequest(
        passenger_name=row["passenger_name"],
        flight_date=row["flight_date"],
        route_id=row["route_id"],
        dest_code=row["dest_code"],
        dest_city=row["dest_city"],
        cabin=row["cabin"],
        seat_number=row["seat_number"],
        seat_position=row["seat_position"],
        pnr=row["pnr"],
        eticket=row["eticket"],
        boarding_group=row["boarding_group"],
    )
    pdf_bytes = build_ticket_pdf(req)
    filename = f"BGI-Ticket-{req.pnr.upper()}-{req.seat_number.upper()}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.delete("/api/bookings/{booking_id}")
def delete_booking(booking_id: int) -> dict:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM bookings WHERE id = ?", (booking_id,))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="Booking not found")
    return {"deleted": True, "id": booking_id}


@app.post("/api/ticket/pdf")
def create_ticket_pdf(req: TicketRequest) -> Response:
    pdf_bytes = build_ticket_pdf(req)
    save_booking(req)
    filename = f"BGI-Ticket-{req.pnr.upper()}-{req.seat_number.upper()}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/")
def read_index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app:app", host="127.0.0.1", port=8000, reload=True)
