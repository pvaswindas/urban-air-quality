# Air Quality, Health & Safety Domain Rules

- **Medical Disclaimer:** Display a persistent `"Not medical advice"` notice on every plan and health view. Always recommend consulting a doctor for active symptoms, pregnancy, young children, or chronic lung/heart conditions.
- **Indian NAQI + WHO Gap:** Compute Indian NAQI locally from raw µg/m³ using CPCB 6-band breakpoints. Explicitly note when "Satisfactory" Indian AQI (PM2.5 up to 60 µg/m³) still exceeds WHO's 24-hour guideline (15 µg/m³).
- **Monitor Outage Guard:** If a station drops offline after a Severe (>400 AQI) reading, warn of possible monitor saturation/outage rather than silently substituting a cleaner distant station.
- **Personalization Proof:** Support living modes (`solo`, `pg_hostel`, `couple`, `with_parents`, `nuclear_family`, `joint_family`). Every recommendation must include:
  1. A `"why_for_you"` explanation citing the user's exact profile traits.
  2. A `"data_basis"` badge (`live_data` vs. `modelled_estimate` vs. `clinical_evidence`) with source citation.
  3. Non-repetition check against the user's last 7 days of action IDs in Firestore.
- **Evidence-Backed Indoor & Cold/CO Rules:**
  - Recommend forced-air kitchen exhaust (~83% frying PM2.5 cut, PMC5295329), 14:00–16:00 IST ventilation (when AQI ≤ 200), ozone-free HEPA or DIY Corsi-Rosenthal filtration, and fitted N95 masks. Never recommend houseplants or cloth masks for PM2.5.
  - In low-pollution/cold regions, trigger moderate-cold cardiovascular advice (13.8–25°C) and hard-coded CO safety rules: never sleep with a lit angithi/sigri/kangri, debunk the "bucket of water" myth, vent gas geysers, and never trust finger pulse oximeters for CO.
  - Always include Indian emergency numbers (`112` / `108` / AIIMS National Poisons Information Centre `1800-116-117`) on severe/CO/red-flag alerts.
