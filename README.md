# Grantley Adams International Airport (BGI) — Flight Ticket & Boarding Pass Generator

A full-stack flight ticket and boarding pass generator built with **Python (FastAPI + fpdf2 + SQLite)** and **HTML/CSS + React 18**, themed around **Grantley Adams International Airport (BGI)** in Seawell, Christ Church, Barbados (est. 1938 as Seawell Airport, renamed 1976 for Sir Grantley Herbert Adams, and historic British Airways Concorde hub).

## Features

- **Passenger & Flight Customization**: Set passenger full name, flight date, route (`BGI → LHR`, `BGI → JFK`, `BGI → MIA`, `BGI → YYZ`, `LHR → BGI`), and cabin class (`Concorde Supersonic`, `Business Club`, `Economy`).
- **Auto-Generated Seat Number & PNR**: Automatically assigns cabin-appropriate seats (e.g. `2A Window`, `14F Window`), boarding zones, booking reference (`PNR`), and e-ticket number.
- **PDF Boarding Pass Export**: Generates an airline-grade landscape PDF boarding pass (`BGI-Ticket-<PNR>-<SEAT>.pdf`) with a perforated stub and barcode.
- **SQLite Database Persistence**: Automatically stores every booked passenger in `flight_bookings.db` (`bookings` table), allowing you to view all booked passengers, re-download their PDF ticket, or delete a booking.

## How to Run the Code

### 1. Open the project folder

```powershell
cd "c:\Users\Jason Evans\Desktop\flighttic"
```

### 2. Install Python dependencies (if not already installed)

```powershell
pip install -r requirements.txt
```

### 3. Start the server

```powershell
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

*(You can also run `python app.py` directly.)*

### 4. Open in your browser

Visit:

```
http://127.0.0.1:8000
```

## Database Details

- Database file: `flight_bookings.db` (created automatically in the project root on startup).
- Table: `bookings` (`id`, `passenger_name`, `flight_date`, `route_id`, `flight_no`, `cabin`, `seat_number`, `seat_position`, `boarding_group`, `pnr`, `eticket`, `created_at`).
- API endpoints:
  - `GET /api/bookings` — List all saved bookings
  - `GET /api/bookings/{id}/pdf` — Download PDF for a saved booking
  - `DELETE /api/bookings/{id}` — Remove a booking from the database
