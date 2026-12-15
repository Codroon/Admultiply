import { Footer } from "@/components/landing/footer";
import { Nav } from "@/components/landing/nav";

/* The frame around the legal pages: the site's own bar and footer, so a
   reader who arrives here from a search or from the checkout is on the same
   site as everyone else and can get to the product, the prices and the other
   two documents. (These pages once had a bare frame of their own, from when
   the bar's links were anchors that only worked on the landing page.) */
export default function LegalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="site">
      <Nav />
      {children}
      <Footer />
    </main>
  );
}
