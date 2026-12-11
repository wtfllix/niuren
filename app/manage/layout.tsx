import { ManageShell } from "@/components/manage-shell";
import "./manage.css";

export default function ManageLayout({ children }: { children: React.ReactNode }) {
  return <ManageShell>{children}</ManageShell>;
}
