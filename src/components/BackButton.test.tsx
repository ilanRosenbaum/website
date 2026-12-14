import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import ToLive from "../pages/leaderboards/places/ToLive";
import BackButton from "./BackButton";

jest.mock("../pages/leaderboards/places/ToLiveRaw", () => () => null);

const colors = { color: "#603b61", textColor: "#ffefdb" };
const getBackLink = () => screen.getByRole("link", { name: "Back" });

function CurrentPath() {
  return <output>{useLocation().pathname}</output>;
}

test("Places To Live goes back to Places on a direct visit", () => {
  render(
    <MemoryRouter initialEntries={["/writing/leaderboards/places/toLive"]}>
      <Routes>
        <Route path="/writing/leaderboards/places/toLive" element={<ToLive />} />
        <Route path="/writing/leaderboards/places" element={<h1>Places</h1>} />
      </Routes>
    </MemoryRouter>
  );

  fireEvent.click(getBackLink());
  expect(screen.getByRole("heading", { name: "Places" })).toBeTruthy();
});

test.each([
  ["/writing/reviews/2026-earbuds/?filter=new#top", "/writing/reviews"],
  ["/writing/research/example", "/writing/research"],
  ["/writing/blog/example", "/writing/blog"],
  ["/writing/reviews", "/writing"],
  ["/writing/leaderboards/places", "/writing/leaderboards"],
  ["/writing/leaderboards", "/writing"],
  ["/cooking", "/"],
])("Back from %s links to %s", (from, parent) => {
  render(<MemoryRouter initialEntries={[from]}><BackButton {...colors} /></MemoryRouter>);
  expect(getBackLink().getAttribute("href")).toBe(parent);
});

test("an explicit destination can override the URL parent", () => {
  render(<MemoryRouter initialEntries={["/photography/usa/northEast/newYork/nyc"]}><BackButton {...colors} to="/photography/usa/northEast" /></MemoryRouter>);
  expect(getBackLink().getAttribute("href")).toBe("/photography/usa/northEast");
});

test("a contextual Help link returns to its source even when an explicit destination exists", () => {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/writing/about/photography", state: { backTo: "/photography/usa" } }]}>
      <BackButton {...colors} to="/writing/about" />
      <CurrentPath />
    </MemoryRouter>
  );

  fireEvent.click(getBackLink());
  expect(screen.getByRole("status").textContent).toBe("/photography/usa");
});

test("custom click behavior can cancel navigation", () => {
  render(
    <MemoryRouter initialEntries={["/writing/reviews"]}>
      <BackButton {...colors} onClick={event => event.preventDefault()} />
      <CurrentPath />
    </MemoryRouter>
  );

  fireEvent.click(getBackLink());
  expect(screen.getByRole("status").textContent).toBe("/writing/reviews");
});