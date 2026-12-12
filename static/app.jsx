const { useEffect, useMemo, useState } = React;

function BarcodeSVG({ seed, height = 38 }) {
  const bars = useMemo(() => {
    let hash = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const items = [];
    let x = 0;
    let state = hash >>> 0;
    while (x < 260) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const w = 1 + (state % 3);
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const gap = 1 + (state % 3);
      items.push({ x, w });
      x += w + gap;
    }
    return items;
  }, [seed]);

  return (
    <svg
      viewBox={`0 0 260 ${height}`}
      width="100%"
      height={height}
      preserveAspectRatio="none"
      aria-label="Boarding pass barcode"
      role="img"
    >
      {bars.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={0} width={bar.w} height={height} fill="#0f172a" />
      ))}
    </svg>
  );
}

function formatReadableDate(isoDate) {
  if (!isoDate) return "—";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return isoDate;
  return d
    .toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    .toUpperCase();
}

function App() {
  const [info, setInfo] = useState(null);
  const [passengerName, setPassengerName] = useState("Jason Evans");
  const [flightDate, setFlightDate] = useState("");
  const [routeId, setRouteId] = useState("BGI-LHR");
  const [destCity, setDestCity] = useState("London Heathrow");
  const [destCode, setDestCode] = useState("LHR");
  const [cabin, setCabin] = useState("Concorde Supersonic");
  const [seatInfo, setSeatInfo] = useState({
    seat: "2A",
    position: "Window",
    group: "ZONE 1",
    pnr: "BGI938",
    eticket: "125-7619382026",
  });
  const [loadingSeat, setLoadingSeat] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [bookings, setBookings] = useState([]);
  const [error, setError] = useState("");

  const fetchBookings = () => {
    fetch("/api/bookings")
      .then((res) => res.json())
      .then((rows) => setBookings(Array.isArray(rows) ? rows : []))
      .catch(() => {});
  };

  useEffect(() => {
    fetch("/api/info")
      .then((res) => res.json())
      .then((data) => {
        setInfo(data);
        setFlightDate(data.today || new Date().toISOString().slice(0, 10));
      })
      .catch(() => setError("Unable to load airport metadata from backend."));
    fetchBookings();
  }, []);

  const regenerateSeat = async (selectedCabin = cabin, keepPnr = false) => {
    setLoadingSeat(true);
    setError("");
    try {
      const res = await fetch("/api/seat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cabin: selectedCabin }),
      });
      if (!res.ok) throw new Error("Failed to generate seat");
      const data = await res.json();
      setSeatInfo((prev) => ({
        seat: data.seat,
        position: data.position,
        group: data.group,
        pnr: keepPnr ? prev.pnr : data.pnr,
        eticket: keepPnr ? prev.eticket : data.eticket,
      }));
    } catch (err) {
      setError("Could not auto-generate seat number.");
    } finally {
      setLoadingSeat(false);
    }
  };

  useEffect(() => {
    regenerateSeat(cabin, false);
  }, []);

  const handleRouteChange = (nextRouteId) => {
    setRouteId(nextRouteId);
    const preset = info?.routes?.[nextRouteId];
    if (preset) {
      setDestCity(preset.dest_city);
      setDestCode(preset.dest_code);
    }
  };

  const handleCabinChange = (nextCabin) => {
    setCabin(nextCabin);
    regenerateSeat(nextCabin, true);
  };

  const handleDownloadPdf = async (e) => {
    e.preventDefault();
    if (!passengerName.trim()) {
      setError("Please enter a passenger name before generating the PDF.");
      return;
    }
    if (!flightDate) {
      setError("Please select a flight date.");
      return;
    }

    if (!destCity.trim() || !destCode.trim()) {
      setError("Please enter a destination city and 3-letter airport code.");
      return;
    }

    setDownloading(true);
    setError("");
    try {
      const res = await fetch("/api/ticket/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          passenger_name: passengerName.trim(),
          flight_date: flightDate,
          route_id: routeId,
          dest_code: destCode.trim().toUpperCase(),
          dest_city: destCity.trim(),
          cabin,
          seat_number: seatInfo.seat,
          seat_position: seatInfo.position,
          pnr: seatInfo.pnr,
          eticket: seatInfo.eticket,
          boarding_group: seatInfo.group,
        }),
      });
      if (!res.ok) {
        const msg = await res.text();
        throw new Error(msg || "PDF generation failed");
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `BGI-Ticket-${seatInfo.pnr}-${seatInfo.seat}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      fetchBookings();
    } catch (err) {
      if (err instanceof TypeError) {
        setError("Cannot reach backend server — make sure uvicorn is running on port 8000.");
      } else {
        setError(err.message || "Failed to generate PDF ticket.");
      }
    } finally {
      setDownloading(false);
    }
  };

  const handleDeleteBooking = async (bookingId) => {
    try {
      const res = await fetch(`/api/bookings/${bookingId}`, { method: "DELETE" });
      if (res.ok) {
        setBookings((prev) => prev.filter((b) => b.id !== bookingId));
      }
    } catch (_) {
      setError("Failed to delete booking.");
    }
  };

  const baseRoute = info?.routes?.[routeId] || {
    origin_code: "BGI",
    origin_city: "Bridgetown (Seawell)",
    dest_code: "LHR",
    dest_city: "London Heathrow",
    flight_no: "BA 2154",
    aircraft: "Concorde Heritage / B777",
    duration: "8h 25m",
    dep_time: "17:45",
    arr_time: "06:10+1",
    gate: "G04",
    terminal: "Concorde Wing",
  };

  const route = {
    ...baseRoute,
    dest_code: (destCode || baseRoute.dest_code).trim().toUpperCase(),
    dest_city: (destCity || baseRoute.dest_city).trim(),
  };

  const displayPassenger = (passengerName || "PASSENGER NAME").trim().toUpperCase();
  const formattedDate = formatReadableDate(flightDate);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">BGI</div>
          <div>
            <h1>Grantley Adams International Airport</h1>
            <p>Seawell, Christ Church, Barbados • Executive Flight Ticket &amp; Boarding Pass</p>
          </div>
        </div>
        <div className="heritage-pills">
          <span className="pill pill-gold">Concorde Heritage Hub</span>
          <span className="pill">Origins: Seawell 1938</span>
          <span className="pill">13 km SE of Bridgetown</span>
        </div>
      </header>

      <main className="workspace">
        <section className="panel" aria-label="Ticket Configuration">
          <h2 className="panel-title">
            <span>Passenger &amp; Flight Setup</span>
          </h2>

          <form className="form-grid" onSubmit={handleDownloadPdf}>
            <div className="field">
              <label htmlFor="passenger-name">Passenger Full Name</label>
              <input
                id="passenger-name"
                type="text"
                value={passengerName}
                onChange={(e) => setPassengerName(e.target.value)}
                placeholder="e.g. Jason Evans"
                maxLength={80}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="flight-date">Flight Date</label>
              <input
                id="flight-date"
                type="date"
                value={flightDate}
                onChange={(e) => setFlightDate(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="flight-route">Route Preset (BGI Hub)</label>
              <select
                id="flight-route"
                value={routeId}
                onChange={(e) => handleRouteChange(e.target.value)}
              >
                {info?.routes ? (
                  Object.entries(info.routes).map(([id, r]) => (
                    <option key={id} value={id}>
                      {r.origin_code} → {r.dest_code} ({r.flight_no} • {r.dest_city})
                    </option>
                  ))
                ) : (
                  <option value="BGI-LHR">BGI → LHR (BA 2154 • London Heathrow)</option>
                )}
              </select>
            </div>

            <div className="field-row-2">
              <div className="field">
                <label htmlFor="dest-city">Destination City / Airport</label>
                <input
                  id="dest-city"
                  type="text"
                  value={destCity}
                  onChange={(e) => setDestCity(e.target.value)}
                  placeholder="e.g. Paris Charles de Gaulle"
                  maxLength={60}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="dest-code">Code</label>
                <input
                  id="dest-code"
                  type="text"
                  value={destCode}
                  onChange={(e) => setDestCode(e.target.value.toUpperCase())}
                  placeholder="CDG"
                  maxLength={4}
                  required
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="cabin-class">Cabin Class</label>
              <select
                id="cabin-class"
                value={cabin}
                onChange={(e) => handleCabinChange(e.target.value)}
              >
                {(info?.cabins || ["Concorde Supersonic", "Business Club", "Economy"]).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>Auto-Generated Seat Number</label>
              <div className="seat-box">
                <div className="seat-value">
                  <span className="seat-code">{seatInfo.seat}</span>
                  <span className="seat-pos">{seatInfo.position} • {seatInfo.group}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => regenerateSeat(cabin, true)}
                  disabled={loadingSeat}
                >
                  {loadingSeat ? "..." : "New Seat"}
                </button>
              </div>
            </div>

            {error && <div className="error-banner">{error}</div>}

            <button type="submit" className="btn btn-primary" disabled={downloading}>
              {downloading ? "Booking & Generating PDF..." : "Book & Download PDF Ticket"}
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => regenerateSeat(cabin, false)}
              disabled={loadingSeat}
            >
              New Booking Reference (PNR) &amp; Seat
            </button>
          </form>
        </section>

        <section className="ticket-stage" aria-label="Live Boarding Pass Preview">
          <article className="ticket-card">
            <div className="ticket-header">
              <div className="ticket-header-left">
                <h2>GRANTLEY ADAMS INTERNATIONAL (BGI)</h2>
                <span>SEAWELL, CHRIST CHURCH, BARBADOS • CONCORDE HERITAGE EDITION</span>
              </div>
              <div className="ticket-header-right">
                <strong>BOARDING PASS</strong>
                <span>{cabin.toUpperCase()}</span>
              </div>
            </div>

            <div className="ticket-body">
              <div className="ticket-main">
                <div className="route-row">
                  <div className="airport-block">
                    <div className="iata">{route.origin_code}</div>
                    <div className="city">{route.origin_city}</div>
                  </div>

                  <div className="flight-arc">
                    <div className="flight-no">{route.flight_no}</div>
                    <div className="arc-line" />
                    <div className="duration">{route.duration}</div>
                  </div>

                  <div className="airport-block" style={{ textAlign: "right" }}>
                    <div className="iata">{route.dest_code}</div>
                    <div className="city">{route.dest_city}</div>
                  </div>

                  <div className="seat-badge-card">
                    <div className="lbl">SEAT</div>
                    <div className="val">{seatInfo.seat}</div>
                    <div className="sub">{seatInfo.position.toUpperCase()}</div>
                  </div>
                </div>

                <div className="meta-grid">
                  <div className="meta-item">
                    <div className="lbl">Passenger Name</div>
                    <div className="val">{displayPassenger}</div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Flight Date</div>
                    <div className="val">{formattedDate}</div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Boarding Group</div>
                    <div className="val mono">{seatInfo.group}</div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Departure / Arrival</div>
                    <div className="val mono">
                      {route.dep_time} → {route.arr_time}
                    </div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Gate / Terminal</div>
                    <div className="val">
                      {route.gate} • {route.terminal}
                    </div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Booking Ref (PNR)</div>
                    <div className="val mono">{seatInfo.pnr}</div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Aircraft</div>
                    <div className="val">{route.aircraft}</div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">E-Ticket Number</div>
                    <div className="val mono">{seatInfo.eticket}</div>
                  </div>
                </div>

                <div className="barcode-wrap">
                  <BarcodeSVG seed={`${seatInfo.pnr}-${seatInfo.seat}-${displayPassenger}`} height={36} />
                  <div className="heritage-foot">
                    BGI: Originally Seawell Airport (1938), renamed 1976 for Sir Grantley Herbert Adams • British Airways Concorde Connection
                  </div>
                </div>
              </div>

              <aside className="ticket-stub">
                <div className="stub-grid">
                  <div className="meta-item span-2">
                    <div className="lbl">Passenger</div>
                    <div className="val">{displayPassenger}</div>
                  </div>
                  <div className="meta-item span-2">
                    <div className="lbl">Flight</div>
                    <div className="val mono">
                      {route.origin_code} → {route.dest_code} ({route.flight_no})
                    </div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Date</div>
                    <div className="val">{formattedDate}</div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Seat</div>
                    <div className="val mono">{seatInfo.seat}</div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">Gate</div>
                    <div className="val">{route.gate}</div>
                  </div>
                  <div className="meta-item">
                    <div className="lbl">PNR</div>
                    <div className="val mono">{seatInfo.pnr}</div>
                  </div>
                </div>

                <div>
                  <BarcodeSVG seed={`STUB-${seatInfo.pnr}-${seatInfo.seat}`} height={34} />
                  <div className="stub-footer" style={{ marginTop: "8px" }}>
                    <span>{seatInfo.group}</span>
                    <span>BGI • BARBADOS</span>
                  </div>
                </div>
              </aside>
            </div>
          </article>

          <div className="highlights-grid">
            <div className="highlight-card">
              <h3>Eastern Caribbean Hub</h3>
              <p>
                Barbados's sole commercial airport, located in Seawell, Christ Church — 13 km (8 miles) southeast of Bridgetown.
              </p>
            </div>
            <div className="highlight-card">
              <h3>Origins (1938 &amp; 1976)</h3>
              <p>
                Aviation began here in 1938 as Seawell Airport and was renamed in 1976 to honor Sir Grantley Herbert Adams, Barbados's first premier.
              </p>
            </div>
            <div className="highlight-card">
              <h3>Concorde Connection</h3>
              <p>
                Famously hosted British Airways' supersonic Concorde and sits right next to the Barbados Concorde Experience.
              </p>
            </div>
          </div>
        </section>
      </main>

      <section className="panel bookings-section" aria-label="Booked Passengers Database">
        <div className="bookings-header">
          <h2>Booked Passengers (SQLite Database)</h2>
          <span className="bookings-count">
            {bookings.length} {bookings.length === 1 ? "passenger" : "passengers"} recorded
          </span>
        </div>

        {bookings.length === 0 ? (
          <div className="empty-state">
            No bookings saved yet. Fill in a passenger name and click &ldquo;Book &amp; Download PDF Ticket&rdquo; to store a booking.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="bookings-table">
              <thead>
                <tr>
                  <th>Passenger</th>
                  <th>Route</th>
                  <th>Flight Date</th>
                  <th>Seat</th>
                  <th>Cabin</th>
                  <th>PNR</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td><strong>{b.passenger_name}</strong></td>
                    <td className="mono">
                      BGI → {b.dest_code || b.route_id} ({b.flight_no})
                    </td>
                    <td>{formatReadableDate(b.flight_date)}</td>
                    <td className="mono">{b.seat_number} ({b.seat_position})</td>
                    <td>{b.cabin}</td>
                    <td className="mono">{b.pnr}</td>
                    <td>
                      <div className="table-actions">
                        <a
                          className="btn btn-secondary"
                          href={`/api/bookings/${b.id}/pdf`}
                          download
                        >
                          PDF
                        </a>
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => handleDeleteBooking(b.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
