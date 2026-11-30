import React from "react";
import { isSystem } from "../utils/galaxyPlaces";
import { MapNavigate } from "./RouteOrigin";
import SierpinskiHexagon from "./SierpinskiHexagon";
import { loadSierpinskiPageConfig, loadSkyView } from "../utils/sierpinskiConfig";

const SierpinskiPage: React.FC<{ pageId: string }> = ({ pageId }) => {
  const navigate = React.useContext(MapNavigate);
  return <SierpinskiHexagon config={loadSierpinskiPageConfig(pageId, navigate)}
    skyView={loadSkyView(pageId)} galaxySystem={isSystem(pageId) ? pageId : undefined} />;
};

export default SierpinskiPage;
