import { Link } from "react-router-dom";
import { useI18n } from "../lib/i18n";

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <div className="page">
      <div className="panel empty-board">
        <h2>{t("notFound.title")}</h2>
        <p>{t("notFound.body")}</p>
        <Link className="button primary" to="/sessions">
          {t("notFound.back")}
        </Link>
      </div>
    </div>
  );
}
