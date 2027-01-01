import DemoHome from "@/components/DemoHome";
import { affarioStructuredData, homeMetadata } from "@/lib/seoMetadata";
import { showcaseHomeEnabled } from "@/services/showcaseHome";

export const metadata = homeMetadata;

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(affarioStructuredData).replace(/</g, "\\u003c"),
        }}
      />
      <DemoHome showcaseEnabled={showcaseHomeEnabled()} />
    </>
  );
}
