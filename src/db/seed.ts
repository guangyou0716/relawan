import type { Database } from "bun:sqlite";

interface SeedEvent {
  slug: string;
  title: string;
  organiser: string;
  location: string;
  summary: string;
  shifts: {
    role_name: string;
    start_at: string;
    end_at: string;
    capacity: number;
    notes: string;
    confirmedCount: number;
    waitlistedCount: number;
  }[];
}

const SYNTHETIC_VOLUNTEERS: { full_name: string; email: string; skills: string }[] = [
  {
    full_name: "Aisyah Rahman",
    email: "aisyah.rahman@example.test",
    skills: "First Aid, Coordination",
  },
  { full_name: "Boon Kiat Lim", email: "boonkiat.lim@example.test", skills: "Logistics, Driving" },
  {
    full_name: "Chitra Devi Nair",
    email: "chitra.nair@example.test",
    skills: "Registration, BM/EN/TA",
  },
  { full_name: "Daniel Tan", email: "daniel.tan@example.test", skills: "Food Handling, Packing" },
  {
    full_name: "Farah Nabilah",
    email: "farah.nabilah@example.test",
    skills: "Crowd Marshal, Safety",
  },
  {
    full_name: "Hafizuddin Aziz",
    email: "hafiz.aziz@example.test",
    skills: "Inventory, Heavy Lifting",
  },
  { full_name: "Jia Wei Ooi", email: "jiawei.ooi@example.test", skills: "Sorting, Data Tally" },
  {
    full_name: "Kavitha Subramaniam",
    email: "kavitha.s@example.test",
    skills: "First Aid, Hospitality",
  },
  {
    full_name: "Mei Ling Chong",
    email: "meiling.chong@example.test",
    skills: "Registration, Photography",
  },
  {
    full_name: "Syafiq Hakim",
    email: "syafiq.hakim@example.test",
    skills: "Logistics, Waste Audit",
  },
  {
    full_name: "Nurul Huda Ismail",
    email: "nurul.huda@example.test",
    skills: "Registration, First Aid",
  },
  {
    full_name: "Wei Jian Khor",
    email: "weijian.khor@example.test",
    skills: "Packing, Heavy Lifting",
  },
  {
    full_name: "Priya Darshini",
    email: "priya.darshini@example.test",
    skills: "Coordination, Hospitality",
  },
  {
    full_name: "Zulhilmi Yusof",
    email: "zulhilmi.yusof@example.test",
    skills: "Crowd Marshal, Driving",
  },
];

const SYNTHETIC_EVENTS: SeedEvent[] = [
  {
    slug: "pantai-bersih-penang",
    title: "Pantai Bersih Penang — Coastal Cleanup",
    organiser: "Sahabat Pantai Utara (Sample Org)",
    location: "Batu Ferringhi Shoreline, Penang",
    summary:
      "Morning coastal litter sweep and marine-debris weigh-in along a 1.2 km stretch. Gloves, reusable sacks, and refillable water stations are provided on site.",
    shifts: [
      {
        role_name: "Beach Sweeper",
        start_at: "2027-01-09T07:30:00+08:00",
        end_at: "2027-01-09T10:30:00+08:00",
        capacity: 8,
        notes: "Wear covered shoes and sun protection. Meet at Sector A gazebo.",
        confirmedCount: 6,
        waitlistedCount: 0,
      },
      {
        role_name: "Waste Sorting & Weigh-In",
        start_at: "2027-01-09T08:30:00+08:00",
        end_at: "2027-01-09T11:30:00+08:00",
        capacity: 4,
        notes: "Separate plastics, glass, and fishing gear; log weights per sector.",
        confirmedCount: 4,
        waitlistedCount: 2,
      },
      {
        role_name: "First Aid & Hydration Desk",
        start_at: "2027-01-09T07:15:00+08:00",
        end_at: "2027-01-09T11:45:00+08:00",
        capacity: 2,
        notes: "Basic first-aid certification preferred. Manage shade tent and water refills.",
        confirmedCount: 1,
        waitlistedCount: 0,
      },
    ],
  },
  {
    slug: "butterworth-food-rescue",
    title: "Butterworth Surplus Food Rescue & Packing",
    organiser: "Dapur Komuniti Seberang (Sample Org)",
    location: "Dewan Komuniti Bagan, Butterworth",
    summary:
      "Sort fresh market surplus produce and assemble balanced dry-and-fresh care packs for 60 community households.",
    shifts: [
      {
        role_name: "Produce Sorting",
        start_at: "2027-01-10T08:00:00+08:00",
        end_at: "2027-01-10T10:30:00+08:00",
        capacity: 6,
        notes: "Inspect incoming crates, trim bruised greens, and portion into 1 kg bags.",
        confirmedCount: 4,
        waitlistedCount: 0,
      },
      {
        role_name: "Family Pack Assembly",
        start_at: "2027-01-10T10:00:00+08:00",
        end_at: "2027-01-10T12:30:00+08:00",
        capacity: 6,
        notes: "Pack rice, cooking oil, and sorted produce according to household size.",
        confirmedCount: 6,
        waitlistedCount: 1,
      },
      {
        role_name: "Van Loading & Dispatch",
        start_at: "2027-01-10T12:00:00+08:00",
        end_at: "2027-01-10T14:00:00+08:00",
        capacity: 3,
        notes: "Load crates by delivery zone and verify handover checklist with drivers.",
        confirmedCount: 2,
        waitlistedCount: 0,
      },
    ],
  },
  {
    slug: "georgetown-heritage-walk",
    title: "George Town Heritage Walk — Route Marshals",
    organiser: "Warisan Jalanan Pulau Pinang (Sample Org)",
    location: "Armenian Street Start Point, Penang",
    summary:
      "Support a free community walking tour with friendly check-in, junction safety marshalling, and hydration stops.",
    shifts: [
      {
        role_name: "Registration & Wristbands",
        start_at: "2027-01-16T07:00:00+08:00",
        end_at: "2027-01-16T09:00:00+08:00",
        capacity: 4,
        notes: "Check in walkers, hand out route maps, and brief group wave starts.",
        confirmedCount: 2,
        waitlistedCount: 0,
      },
      {
        role_name: "Junction Marshal",
        start_at: "2027-01-16T07:45:00+08:00",
        end_at: "2027-01-16T11:00:00+08:00",
        capacity: 6,
        notes: "High-vis vest provided. Guide participants safely across shophouse lanes.",
        confirmedCount: 3,
        waitlistedCount: 0,
      },
    ],
  },
  {
    slug: "northern-flood-relief-kits",
    title: "Northern Flood Relief Kit Preparation",
    organiser: "Bantuan Banjir Komuniti (Sample Org)",
    location: "Pusat Logistik Simpang Ampat, Penang",
    summary:
      "Pre-pack waterproof hygiene, torchlight, and ready-to-eat kits ahead of monsoon standby.",
    shifts: [
      {
        role_name: "Kit Packing",
        start_at: "2027-01-17T09:00:00+08:00",
        end_at: "2027-01-17T12:00:00+08:00",
        capacity: 10,
        notes: "Assemble standard 12-item family standby boxes at stations 1–4.",
        confirmedCount: 5,
        waitlistedCount: 0,
      },
      {
        role_name: "Inventory Tally & Labelling",
        start_at: "2027-01-17T09:30:00+08:00",
        end_at: "2027-01-17T12:30:00+08:00",
        capacity: 3,
        notes: "Record batch expiry dates and seal pallet manifests.",
        confirmedCount: 1,
        waitlistedCount: 0,
      },
    ],
  },
];

export function seedDatabase(db: Database): boolean {
  const existing = db.query<{ count: number }, []>("SELECT COUNT(*) AS count FROM events").get();
  if (existing && existing.count > 0) {
    return false;
  }

  const now = "2026-12-18T12:00:00+08:00";

  const tx = db.transaction(() => {
    const insertVolunteer = db.prepare(
      "INSERT INTO volunteers (full_name, email, skills, created_at) VALUES (?, ?, ?, ?)",
    );
    const volunteerIds: number[] = [];
    for (const v of SYNTHETIC_VOLUNTEERS) {
      const res = insertVolunteer.run(v.full_name, v.email, v.skills, now);
      volunteerIds.push(Number(res.lastInsertRowid));
    }

    const insertEvent = db.prepare(
      "INSERT INTO events (slug, title, organiser, location, summary, status, created_at) VALUES (?, ?, ?, ?, ?, 'published', ?)",
    );
    const insertShift = db.prepare(
      "INSERT INTO shifts (event_id, role_name, start_at, end_at, capacity, notes) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const insertSignup = db.prepare(
      "INSERT INTO signups (shift_id, volunteer_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    );

    for (const ev of SYNTHETIC_EVENTS) {
      const evRes = insertEvent.run(ev.slug, ev.title, ev.organiser, ev.location, ev.summary, now);
      const eventId = Number(evRes.lastInsertRowid);

      let volCursor = 0;
      for (const sh of ev.shifts) {
        const shRes = insertShift.run(
          eventId,
          sh.role_name,
          sh.start_at,
          sh.end_at,
          sh.capacity,
          sh.notes,
        );
        const shiftId = Number(shRes.lastInsertRowid);

        for (let i = 0; i < sh.confirmedCount; i++) {
          const volId = volunteerIds[volCursor % volunteerIds.length];
          volCursor++;
          if (volId !== undefined) {
            const ts = `2026-12-18T12:${String(10 + i).padStart(2, "0")}:00+08:00`;
            insertSignup.run(shiftId, volId, "confirmed", ts, ts);
          }
        }
        for (let i = 0; i < sh.waitlistedCount; i++) {
          const volId = volunteerIds[volCursor % volunteerIds.length];
          volCursor++;
          if (volId !== undefined) {
            const ts = `2026-12-18T13:${String(10 + i).padStart(2, "0")}:00+08:00`;
            insertSignup.run(shiftId, volId, "waitlisted", ts, ts);
          }
        }
      }
    }
  });

  tx.immediate();
  return true;
}
