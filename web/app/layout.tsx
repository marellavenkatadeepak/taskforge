import "./style.css";
export const metadata = {
  title: "TaskForge · Job operations",
  description: "Distributed jobs. Reliable execution. Real-time visibility.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
