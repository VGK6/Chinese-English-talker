import { Link } from "react-router-dom";

export default function NotFoundPage() {
  return (
    <section className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
      <h1 className="text-4xl font-bold text-primary">404</h1>
      <p className="text-sm text-muted">页面不存在或已移动。</p>
      <Link
        to="/words"
        className="rounded-btn border border-primary/40 bg-primary/10 px-4 py-2 text-sm text-primary"
      >
        返回首页
      </Link>
    </section>
  );
}
