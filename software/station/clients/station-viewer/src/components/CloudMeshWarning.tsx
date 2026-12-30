import { TriangleAlert } from "lucide-react";

export default function CloudMeshWarning() {
  return (
    <div role="note" className="flex items-start gap-2.5 rounded-lg border border-accent-warning/30 bg-accent-warning/5 p-3 text-sm leading-5">
      <TriangleAlert className="mt-0.5 shrink-0 text-accent-warning" size={16} aria-hidden="true" />
      <p className="text-text-secondary">
        <strong className="font-semibold text-text-primary">Mesh is off.</strong>{" "}
        Pairing and uploads still work. For remote access, restart Station with <code className="whitespace-nowrap font-medium text-text-primary">--mesh</code>.
      </p>
    </div>
  );
}
