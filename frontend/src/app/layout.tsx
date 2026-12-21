import "@fontsource-variable/newsreader";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "katex/dist/katex.min.css";
import "@xyflow/react/dist/style.css";
import "./style.css";
export const metadata = {
  title: "Owlery | Common Room",
  description: "Your local study academy",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
