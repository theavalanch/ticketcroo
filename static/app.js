const h = React.createElement;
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

  return h(
    "svg",
    {
      viewBox: `0 0 260 ${height}`,
      width: "100%",
      height,
      preserveAspectRatio: "none",
      "aria-label": "Boarding pass barcode",
      role: "img",
    },
    bars.map((bar, idx) =>
      h("rect", { key: idx, x: bar.x, y: 0, width: bar.w, height, fill: "#0f172a" })
    )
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
  const [flightDate, setFlightDate] = useState(new Date().toISOString().slice(0, 10));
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
        if (data.today) setFlightDate(data.today);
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
    } catch (_) {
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
    const preset = info && info.routes ? info.routes[nextRouteId] : null;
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
        setError("Cannot reach backend server — please try again.");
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

  const baseRoute = (info && info.routes && info.routes[routeId]) || {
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
  const cabinOptions =
    (info && info.cabins) || ["Concorde Supersonic", "Business Club", "Economy"];

  return h(
    "div",
    { className: "app-shell" },
    h(
      "header",
      { className: "topbar" },
      h(
        "div",
        { className: "brand" },
        h("div", { className: "brand-badge" }, "BGI"),
        h(
          "div",
          null,
          h("h1", null, "Grantley Adams International Airport"),
          h(
            "p",
            null,
            "Seawell, Christ Church, Barbados • Executive Flight Ticket & Boarding Pass"
          )
        )
      ),
      h(
        "div",
        { className: "heritage-pills" },
        h("span", { className: "pill pill-gold" }, "Concorde Heritage Hub"),
        h("span", { className: "pill" }, "Origins: Seawell 1938"),
        h("span", { className: "pill" }, "13 km SE of Bridgetown")
      )
    ),
    h(
      "main",
      { className: "workspace" },
      h(
        "section",
        { className: "panel", "aria-label": "Ticket Configuration" },
        h("h2", { className: "panel-title" }, h("span", null, "Passenger & Flight Setup")),
        h(
          "form",
          { className: "form-grid", onSubmit: handleDownloadPdf },
          h(
            "div",
            { className: "field" },
            h("label", { htmlFor: "passenger-name" }, "Passenger Full Name"),
            h("input", {
              id: "passenger-name",
              type: "text",
              value: passengerName,
              onChange: (e) => setPassengerName(e.target.value),
              placeholder: "e.g. Jason Evans",
              maxLength: 80,
              required: true,
            })
          ),
          h(
            "div",
            { className: "field" },
            h("label", { htmlFor: "flight-date" }, "Flight Date"),
            h("input", {
              id: "flight-date",
              type: "date",
              value: flightDate,
              onChange: (e) => setFlightDate(e.target.value),
              required: true,
            })
          ),
          h(
            "div",
            { className: "field" },
            h("label", { htmlFor: "flight-route" }, "Route Preset (BGI Hub)"),
            h(
              "select",
              {
                id: "flight-route",
                value: routeId,
                onChange: (e) => handleRouteChange(e.target.value),
              },
              info && info.routes
                ? Object.entries(info.routes).map(([id, r]) =>
                    h(
                      "option",
                      { key: id, value: id },
                      `${r.origin_code} → ${r.dest_code} (${r.flight_no} • ${r.dest_city})`
                    )
                  )
                : h("option", { value: "BGI-LHR" }, "BGI → LHR (BA 2154 • London Heathrow)")
            )
          ),
          h(
            "div",
            { className: "field-row-2" },
            h(
              "div",
              { className: "field" },
              h("label", { htmlFor: "dest-city" }, "Destination City / Airport"),
              h("input", {
                id: "dest-city",
                type: "text",
                value: destCity,
                onChange: (e) => setDestCity(e.target.value),
                placeholder: "e.g. Paris Charles de Gaulle",
                maxLength: 60,
                required: true,
              })
            ),
            h(
              "div",
              { className: "field" },
              h("label", { htmlFor: "dest-code" }, "Code"),
              h("input", {
                id: "dest-code",
                type: "text",
                value: destCode,
                onChange: (e) => setDestCode(e.target.value.toUpperCase()),
                placeholder: "CDG",
                maxLength: 4,
                required: true,
              })
            )
          ),
          h(
            "div",
            { className: "field" },
            h("label", { htmlFor: "cabin-class" }, "Cabin Class"),
            h(
              "select",
              {
                id: "cabin-class",
                value: cabin,
                onChange: (e) => handleCabinChange(e.target.value),
              },
              cabinOptions.map((c) => h("option", { key: c, value: c }, c))
            )
          ),
          h(
            "div",
            { className: "field" },
            h("label", null, "Auto-Generated Seat Number"),
            h(
              "div",
              { className: "seat-box" },
              h(
                "div",
                { className: "seat-value" },
                h("span", { className: "seat-code" }, seatInfo.seat),
                h("span", { className: "seat-pos" }, `${seatInfo.position} • ${seatInfo.group}`)
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "btn btn-secondary",
                  onClick: () => regenerateSeat(cabin, true),
                  disabled: loadingSeat,
                },
                loadingSeat ? "..." : "New Seat"
              )
            )
          ),
          error ? h("div", { className: "error-banner" }, error) : null,
          h(
            "button",
            { type: "submit", className: "btn btn-primary", disabled: downloading },
            downloading ? "Booking & Generating PDF..." : "Book & Download PDF Ticket"
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn btn-secondary",
              onClick: () => regenerateSeat(cabin, false),
              disabled: loadingSeat,
            },
            "New Booking Reference (PNR) & Seat"
          )
        )
      ),
      h(
        "section",
        { className: "ticket-stage", "aria-label": "Live Boarding Pass Preview" },
        h(
          "article",
          { className: "ticket-card" },
          h(
            "div",
            { className: "ticket-header" },
            h(
              "div",
              { className: "ticket-header-left" },
              h("h2", null, "GRANTLEY ADAMS INTERNATIONAL (BGI)"),
              h("span", null, "SEAWELL, CHRIST CHURCH, BARBADOS • CONCORDE HERITAGE EDITION")
            ),
            h(
              "div",
              { className: "ticket-header-right" },
              h("strong", null, "BOARDING PASS"),
              h("span", null, cabin.toUpperCase())
            )
          ),
          h(
            "div",
            { className: "ticket-body" },
            h(
              "div",
              { className: "ticket-main" },
              h(
                "div",
                { className: "route-row" },
                h(
                  "div",
                  { className: "airport-block" },
                  h("div", { className: "iata" }, route.origin_code),
                  h("div", { className: "city" }, route.origin_city)
                ),
                h(
                  "div",
                  { className: "flight-arc" },
                  h("div", { className: "flight-no" }, route.flight_no),
                  h("div", { className: "arc-line" }),
                  h("div", { className: "duration" }, route.duration)
                ),
                h(
                  "div",
                  { className: "airport-block", style: { textAlign: "right" } },
                  h("div", { className: "iata" }, route.dest_code),
                  h("div", { className: "city" }, route.dest_city)
                ),
                h(
                  "div",
                  { className: "seat-badge-card" },
                  h("div", { className: "lbl" }, "SEAT"),
                  h("div", { className: "val" }, seatInfo.seat),
                  h("div", { className: "sub" }, seatInfo.position.toUpperCase())
                )
              ),
              h(
                "div",
                { className: "meta-grid" },
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Passenger Name"),
                  h("div", { className: "val" }, displayPassenger)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Flight Date"),
                  h("div", { className: "val" }, formattedDate)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Boarding Group"),
                  h("div", { className: "val mono" }, seatInfo.group)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Departure / Arrival"),
                  h("div", { className: "val mono" }, `${route.dep_time} → ${route.arr_time}`)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Gate / Terminal"),
                  h("div", { className: "val" }, `${route.gate} • ${route.terminal}`)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Booking Ref (PNR)"),
                  h("div", { className: "val mono" }, seatInfo.pnr)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Aircraft"),
                  h("div", { className: "val" }, route.aircraft)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "E-Ticket Number"),
                  h("div", { className: "val mono" }, seatInfo.eticket)
                )
              ),
              h(
                "div",
                { className: "barcode-wrap" },
                h(BarcodeSVG, {
                  seed: `${seatInfo.pnr}-${seatInfo.seat}-${displayPassenger}`,
                  height: 36,
                }),
                h(
                  "div",
                  { className: "heritage-foot" },
                  "BGI: Originally Seawell Airport (1938), renamed 1976 for Sir Grantley Herbert Adams • British Airways Concorde Connection"
                )
              )
            ),
            h(
              "aside",
              { className: "ticket-stub" },
              h(
                "div",
                { className: "stub-grid" },
                h(
                  "div",
                  { className: "meta-item span-2" },
                  h("div", { className: "lbl" }, "Passenger"),
                  h("div", { className: "val" }, displayPassenger)
                ),
                h(
                  "div",
                  { className: "meta-item span-2" },
                  h("div", { className: "lbl" }, "Flight"),
                  h(
                    "div",
                    { className: "val mono" },
                    `${route.origin_code} → ${route.dest_code} (${route.flight_no})`
                  )
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Date"),
                  h("div", { className: "val" }, formattedDate)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Seat"),
                  h("div", { className: "val mono" }, seatInfo.seat)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "Gate"),
                  h("div", { className: "val" }, route.gate)
                ),
                h(
                  "div",
                  { className: "meta-item" },
                  h("div", { className: "lbl" }, "PNR"),
                  h("div", { className: "val mono" }, seatInfo.pnr)
                )
              ),
              h(
                "div",
                null,
                h(BarcodeSVG, {
                  seed: `STUB-${seatInfo.pnr}-${seatInfo.seat}`,
                  height: 34,
                }),
                h(
                  "div",
                  { className: "stub-footer", style: { marginTop: "8px" } },
                  h("span", null, seatInfo.group),
                  h("span", null, "BGI • BARBADOS")
                )
              )
            )
          )
        ),
        h(
          "div",
          { className: "highlights-grid" },
          h(
            "div",
            { className: "highlight-card" },
            h("h3", null, "Eastern Caribbean Hub"),
            h(
              "p",
              null,
              "Barbados's sole commercial airport, located in Seawell, Christ Church — 13 km (8 miles) southeast of Bridgetown."
            )
          ),
          h(
            "div",
            { className: "highlight-card" },
            h("h3", null, "Origins (1938 & 1976)"),
            h(
              "p",
              null,
              "Aviation began here in 1938 as Seawell Airport and was renamed in 1976 to honor Sir Grantley Herbert Adams, Barbados's first premier."
            )
          ),
          h(
            "div",
            { className: "highlight-card" },
            h("h3", null, "Concorde Connection"),
            h(
              "p",
              null,
              "Famously hosted British Airways' supersonic Concorde and sits right next to the Barbados Concorde Experience."
            )
          )
        )
      )
    ),
    h(
      "section",
      { className: "panel bookings-section", "aria-label": "Booked Passengers Database" },
      h(
        "div",
        { className: "bookings-header" },
        h("h2", null, "Booked Passengers (SQLite Database)"),
        h(
          "span",
          { className: "bookings-count" },
          `${bookings.length} ${bookings.length === 1 ? "passenger" : "passengers"} recorded`
        )
      ),
      bookings.length === 0
        ? h(
            "div",
            { className: "empty-state" },
            'No bookings saved yet. Fill in a passenger name and click "Book & Download PDF Ticket" to store a booking.'
          )
        : h(
            "div",
            { className: "table-wrap" },
            h(
              "table",
              { className: "bookings-table" },
              h(
                "thead",
                null,
                h(
                  "tr",
                  null,
                  h("th", null, "Passenger"),
                  h("th", null, "Route"),
                  h("th", null, "Flight Date"),
                  h("th", null, "Seat"),
                  h("th", null, "Cabin"),
                  h("th", null, "PNR"),
                  h("th", null, "Actions")
                )
              ),
              h(
                "tbody",
                null,
                bookings.map((b) =>
                  h(
                    "tr",
                    { key: b.id },
                    h("td", null, h("strong", null, b.passenger_name)),
                    h(
                      "td",
                      { className: "mono" },
                      `BGI → ${b.dest_code || b.route_id} (${b.flight_no})`
                    ),
                    h("td", null, formatReadableDate(b.flight_date)),
                    h("td", { className: "mono" }, `${b.seat_number} (${b.seat_position})`),
                    h("td", null, b.cabin),
                    h("td", { className: "mono" }, b.pnr),
                    h(
                      "td",
                      null,
                      h(
                        "div",
                        { className: "table-actions" },
                        h(
                          "a",
                          {
                            className: "btn btn-secondary",
                            href: `/api/bookings/${b.id}/pdf`,
                            download: true,
                          },
                          "PDF"
                        ),
                        h(
                          "button",
                          {
                            type: "button",
                            className: "btn btn-danger",
                            onClick: () => handleDeleteBooking(b.id),
                          },
                          "Delete"
                        )
                      )
                    )
                  )
                )
              )
            )
          )
    )
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(h(App));
