// src/components/PlacePicker.tsx
// Picks the person's home location: type a city and choose from the list, or
// use the browser's location. Follows the ARIA combobox pattern: arrow keys move
// through suggestions, Enter picks, Escape closes.
"use client";

import { useEffect, useId, useRef, useState } from "react";
import { loadGeocoder } from "@/lib/client";
import { cityLabel, type City } from "@/lib/places";
import type { Home } from "@/lib/types";

interface Props {
  home: Home | null;
  onChange: (home: Home | null) => void;
}

export default function PlacePicker({ home, onChange }: Props) {
  const ids = { input: useId(), list: useId(), hint: useId() };
  const [text, setText] = useState(home?.label ?? "");
  const [options, setOptions] = useState<City[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState("");
  const [locating, setLocating] = useState(false);
  const typed = useRef(false);

  // Show the saved place when it changes from outside, like a cleared search or a saved search loading.
  const [shownHome, setShownHome] = useState(home);
  if (home !== shownHome) {
    setShownHome(home);
    if (!home || home.label !== text) setText(home?.label ?? "");
  }

  useEffect(() => {
    if (!typed.current) return;
    let live = true;
    const q = text.trim();
    if (q.length < 2) return;
    loadGeocoder()
      .then((geo) => {
        if (!live) return;
        const found = geo.search(q, 8);
        setOptions(found);
        setOpen(found.length > 0);
        // Nothing is highlighted until the arrow keys move: Enter then picks the top city.
        setActive(-1);
      })
      .catch(() => live && setStatus("The city list did not load. Use your location instead, or try again."));
    return () => {
      live = false;
    };
  }, [text]);

  // Suggestions only show for two or more letters.
  const visible = text.trim().length >= 2 ? options : [];

  function choose(city: City) {
    typed.current = false;
    const label = cityLabel(city);
    setText(label);
    setOpen(false);
    setOptions([]);
    setStatus(`Location set to ${label}.`);
    onChange({ label, lat: city.lat, lon: city.lon, country: city.country });
  }

  function key(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown" && options.length) {
      setOpen(true);
      setActive((a) => (a + 1) % options.length);
    } else if (event.key === "ArrowUp" && options.length) {
      setOpen(true);
      setActive((a) => (a <= 0 ? options.length - 1 : a - 1));
    } else if (event.key === "Enter" && open && visible.length) {
      choose(visible[Math.max(0, active)]);
    } else if (event.key === "Escape" && open) {
      setOpen(false);
    } else return;
    event.preventDefault();
  }

  function locate() {
    if (!navigator.geolocation) {
      setStatus("This browser cannot share its location. Type a city instead.");
      return;
    }
    setLocating(true);
    setStatus("Finding your location...");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        // Name the spot after the nearest city in the list, and take its country.
        let label = "Your location";
        let country = "";
        try {
          const city = (await loadGeocoder()).nearest(lat, lon);
          if (city) {
            label = `Near ${cityLabel(city)}`;
            country = city.country;
          }
        } catch {
          // The label stays "Your location".
        }
        typed.current = false;
        setText(label);
        setLocating(false);
        setStatus(`Location set to ${label}.`);
        onChange({ label, lat, lon, country });
      },
      () => {
        setLocating(false);
        setStatus("The browser did not share a location. Type a city instead.");
      },
      { timeout: 15000, maximumAge: 3600_000 },
    );
  }

  return (
    <div className="place">
      <label htmlFor={ids.input}>Your location</label>
      <div className="place__row">
        <div className="place__box">
          <input
            id={ids.input}
            type="text"
            role="combobox"
            autoComplete="off"
            spellCheck={false}
            placeholder="City, like New York, NY"
            aria-expanded={open}
            aria-controls={ids.list}
            aria-autocomplete="list"
            aria-describedby={ids.hint}
            aria-activedescendant={open && active >= 0 ? `${ids.list}-${active}` : undefined}
            value={text}
            onChange={(e) => {
              typed.current = true;
              setText(e.target.value);
              if (!e.target.value) onChange(null);
            }}
            onKeyDown={key}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
          />
          {open && visible.length > 0 && (
            <ul className="place__list" id={ids.list} role="listbox" aria-label="Matching cities">
              {visible.map((city, i) => (
                <li
                  key={`${city.name}-${city.region}-${city.country}-${city.lat}`}
                  id={`${ids.list}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={i === active ? "place__option place__option--active" : "place__option"}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(city);
                  }}
                >
                  {cityLabel(city)}
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="button" className="button button--secondary place__locate" onClick={locate} disabled={locating}>
          Use my location
        </button>
      </div>
      <p className="field__hint" id={ids.hint}>
        Used for distance, and to hide remote jobs that are not open in your country. It stays in this browser.
      </p>
      <p className="visually-hidden" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
