import { useParams } from "react-router-dom";
import WritingSidebarPage, { WritingItem } from "../../components/Writing";

const reviews: WritingItem[] = [
  {
    id: "2026-earbuds-best-of-the-best",
    title: "2026 Earbuds: Best of the Best",
    date: "2026-12-01",
    htmlPath: "/content/reviews/2026-earbuds.html"
  }
];

export default function Reviews() {
  const { articleId } = useParams();
  return (
    <WritingSidebarPage items={reviews} selectedId={articleId} basePath="/writing/reviews" backTo="/writing" homeContentUrl="/content/BlogHome.md" />
  );
}
