/**
 * The one report dialog, shared by the profile screen and the chat panel.
 *
 * The load-bearing thing here is where the CATEGORY LIST comes from. It is
 * fetched from the server and deliberately not duplicated in the client,
 * because a client copy drifts: it goes on offering a category the server has
 * since renamed or dropped, and the player's report is then rejected for a
 * reason they cannot see.
 *
 * So the test uses a category id the client could not possibly hold a copy of
 * -- one this repo has never defined -- and asserts it renders. Comparing the
 * rendered list against today's REAL categories would prove nothing: that
 * assertion passes just as happily once somebody hardcodes the same list here,
 * which is the exact regression the fetch exists to prevent. Same reasoning as
 * the server-side test that proves a reported chat message carries the
 * CENSORED text: pick a value only the true source could have produced.
 */
import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ReportDialog from "./ReportDialog.svelte";
import { api } from "./api";

/** An id and a label that appear nowhere in this repo but the stub below. */
const INVENTED = { id: "kettle-abuse", label: "Excessive kettle usage" };

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "reportCategories").mockResolvedValue({
    categories: [INVENTED, { id: "chat-abuse", label: "Abusive or offensive chat" }],
  });
});

describe("ReportDialog", () => {
  it("offers whatever the SERVER says, including a category it cannot have a copy of", async () => {
    render(ReportDialog, { props: { targetId: "t", targetName: "Someone", onClose: () => {} } });
    // If this ever comes from a hardcoded list in the client, this label is not
    // in it -- there is nowhere for it to have come from but the fetch.
    expect(await screen.findByText(INVENTED.label)).toBeTruthy();
  });

  it("sends the chosen category for an ACCOUNT via reportPlayer", async () => {
    const spy = vi.spyOn(api, "reportPlayer").mockResolvedValue({ ok: true });
    render(ReportDialog, { props: { targetId: "t-1", targetName: "Someone", onClose: () => {} } });

    await fireEvent.click(await screen.findByText(INVENTED.label));
    await fireEvent.click(screen.getByText("Report"));

    await waitFor(() => expect(spy).toHaveBeenCalledWith("t-1", INVENTED.id));
  });

  it("sends a MESSAGE via reportMessage — an id and a category, never the text", async () => {
    const byId = vi.spyOn(api, "reportMessage").mockResolvedValue({ ok: true });
    const byAccount = vi.spyOn(api, "reportPlayer").mockResolvedValue({ ok: true });
    render(ReportDialog, {
      props: {
        messageId: "c-42",
        targetName: "Someone",
        preset: "chat-abuse",
        context: "the line they said",
        onClose: () => {},
      },
    });

    // Presetting is what lets the chat entry point skip the picker.
    await waitFor(() => expect(screen.getByText("Report")).toBeTruthy());
    await fireEvent.click(screen.getByText("Report"));

    await waitFor(() => expect(byId).toHaveBeenCalledWith("c-42", "chat-abuse"));
    // The account path must NOT also fire: the author is the server's to work
    // out from the message, and this dialog was never told who it is.
    expect(byAccount).not.toHaveBeenCalled();
  });

  it("tells the reporter only that it was filed — no count, no target state", async () => {
    vi.spyOn(api, "reportPlayer").mockResolvedValue({ ok: true });
    render(ReportDialog, { props: { targetId: "t", targetName: "Someone", onClose: () => {} } });

    await fireEvent.click(await screen.findByText(INVENTED.label));
    await fireEvent.click(screen.getByText("Report"));

    const note = await screen.findByText(/Reported/);
    expect(note.textContent).not.toMatch(/\d/); // no "3 reports", no "flagged"
  });

  it("cannot be submitted before a category is chosen", async () => {
    const spy = vi.spyOn(api, "reportPlayer").mockResolvedValue({ ok: true });
    render(ReportDialog, { props: { targetId: "t", targetName: "Someone", onClose: () => {} } });
    await screen.findByText(INVENTED.label);

    const go = screen.getByText("Report") as HTMLButtonElement;
    expect(go.disabled).toBe(true);
    await fireEvent.click(go);
    expect(spy).not.toHaveBeenCalled();
  });

  it("shows the server's refusal rather than a generic failure", async () => {
    vi.spyOn(api, "reportPlayer").mockRejectedValue(new Error("you already reported this player"));
    render(ReportDialog, { props: { targetId: "t", targetName: "Someone", onClose: () => {} } });

    await fireEvent.click(await screen.findByText(INVENTED.label));
    await fireEvent.click(screen.getByText("Report"));

    expect(await screen.findByText("You already reported this player.")).toBeTruthy();
  });
});
