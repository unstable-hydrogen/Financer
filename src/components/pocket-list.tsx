"use client";

import { useState } from "react";
import { TextField } from "@/components/ui/form";
import { Avatar, RowLink } from "@/components/ui/page";

export function PocketList({ people }: { people: { id: string; name: string; owes: string; clear: boolean }[] }) {
  const [text, setText] = useState("");
  const found = people.filter((p) => p.name.toLowerCase().includes(text.trim().toLowerCase()));
  if (people.length === 0) return <p className="mt-8 text-sm text-muted">People you lend to appear here.</p>;
  return (
    <section aria-label="Who owes you" className="mt-6">
      <TextField label="Find a person" hideLabel name="find" type="search" placeholder="Find a person" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      <ul className="mt-3">
        {found.map((p) => <RowLink key={p.id} href={`/lending/borrowers/${p.id}`} lead={<Avatar name={p.name} />} title={p.name} detail={p.clear ? "Nothing owed" : "Owes you"} value={p.owes} />)}
      </ul>
      {found.length === 0 && <p className="mt-4 text-sm text-muted">Nobody by that name.</p>}
    </section>
  );
}
