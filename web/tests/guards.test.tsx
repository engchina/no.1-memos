import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/useCurrentUser", () => ({
  __esModule: true,
  default: vi.fn(),
}));

import useCurrentUser from "@/hooks/useCurrentUser";
import { LandingRoute, RequireAuthRoute } from "@/router/guards";

const mockedUseCurrentUser = vi.mocked(useCurrentUser);

// Minimal User-like stand-in — guards only check truthiness on the value.
const fakeUser = { name: "users/steven" } as unknown as ReturnType<typeof useCurrentUser>;

const LocationProbe = () => {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</div>;
};

const renderAt = (initialEntry: string, children: ReactNode) =>
  render(<MemoryRouter initialEntries={[initialEntry]}>{children}</MemoryRouter>);

describe("LandingRoute", () => {
  it("renders the nested home page for an authenticated visitor at /", () => {
    mockedUseCurrentUser.mockReturnValue(fakeUser);

    renderAt(
      "/",
      <Routes>
        <Route path="/" element={<LandingRoute />}>
          <Route index element={<div data-testid="home">home</div>} />
        </Route>
      </Routes>,
    );

    expect(screen.getByTestId("home")).toHaveTextContent("home");
  });

  it("renders the nested home page while auth initialization is settling", () => {
    mockedUseCurrentUser.mockReturnValue(undefined);

    renderAt(
      "/",
      <Routes>
        <Route path="/" element={<LandingRoute />}>
          <Route index element={<div data-testid="home">home</div>} />
        </Route>
      </Routes>,
    );

    expect(screen.getByTestId("home")).toHaveTextContent("home");
  });

  it("preserves the query string and hash on the local home route", () => {
    mockedUseCurrentUser.mockReturnValue(undefined);

    renderAt(
      "/?filter=tag:work#latest",
      <Routes>
        <Route path="/" element={<LandingRoute />}>
          <Route index element={<LocationProbe />} />
        </Route>
      </Routes>,
    );

    expect(screen.getByTestId("location").textContent).toBe("/?filter=tag:work#latest");
  });
});

describe("RequireAuthRoute", () => {
  it("renders the protected content for authenticated users", () => {
    mockedUseCurrentUser.mockReturnValue(fakeUser);

    renderAt(
      "/setting",
      <Routes>
        <Route element={<RequireAuthRoute />}>
          <Route path="/setting" element={<div data-testid="protected">secret</div>} />
        </Route>
      </Routes>,
    );

    expect(screen.getByTestId("protected")).toHaveTextContent("secret");
  });

  it("redirects unauthenticated users to / while auth initialization is settling", () => {
    mockedUseCurrentUser.mockReturnValue(undefined);

    renderAt(
      "/setting",
      <Routes>
        <Route element={<RequireAuthRoute />}>
          <Route path="/setting" element={<div data-testid="protected">secret</div>} />
        </Route>
        <Route path="/" element={<LocationProbe />} />
      </Routes>,
    );

    expect(screen.getByTestId("location").textContent).toBe("/");
  });
});
