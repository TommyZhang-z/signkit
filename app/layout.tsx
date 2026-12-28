import "@fontsource-variable/inter";
import "@fontsource/caveat/500.css";
import "./style.css";
export const metadata = {
  title: "SignKit · PDF signing",
  description: "Prepare, send and sign PDF documents.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
