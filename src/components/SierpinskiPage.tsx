import React from "react";
import { isSystem } from "../utils/galaxyPlaces";
import { useNavigate } from "react-router-dom";
import SierpinskiHexagon, { HexagonConfig } from "./SierpinskiHexagon";
import { loadSierpinskiPageConfig, loadSkyView, SkyView } from "../utils/sierpinskiConfig";

const SierpinskiPage: React.FC<{ pageId: string }> = ({ pageId }) => {
  const navigate = useNavigate();
  const [page, setPage] = React.useState<{ config: HexagonConfig; sky: SkyView; id: string } | null>(null);

  React.useEffect(() => {
    let canceled = false;

    Promise.all([loadSierpinskiPageConfig(pageId, navigate), loadSkyView(pageId)])
      .then(([config, sky]) => {
        if (!canceled) {
          setPage({ config, sky, id: pageId });
        }
      })
      .catch((error) => {
        console.error(error);
      });

    return () => {
      canceled = true;
    };
  }, [pageId, navigate]);

  if (!page || page.id !== pageId) {
    return <div className="h-screen w-screen bg-black/90 fixed overflow-hidden" />;
  }

  return <SierpinskiHexagon config={page.config} skyView={page.sky} galaxySystem={isSystem(pageId) ? pageId : undefined} />;
};

export default SierpinskiPage;
