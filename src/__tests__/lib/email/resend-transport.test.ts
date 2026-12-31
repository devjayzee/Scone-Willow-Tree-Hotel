import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ResendTransport } from "@/lib/email/resend-transport";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const API_KEY = "test-key";
const FROM = "noreply@willowtree.example";

describe("ResendTransport", () => {
  let fetchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, "fetch");
  });

  afterEach(() => {
    fetchSpy.mockRestore();
  });

  it("POSTs to the Resend endpoint with Authorization and JSON body", async () => {
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 200 }));
    const transport = new ResendTransport(API_KEY, FROM);
    await transport.send({
      to: "user@example.com",
      subject: "Reset your password",
      text: "plain body",
      html: "<p>html body</p>",
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(RESEND_ENDPOINT);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${API_KEY}`);
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("serializes from/to/subject/text/html into the request body", async () => {
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 200 }));
    const transport = new ResendTransport(API_KEY, FROM);
    await transport.send({
      to: "user@example.com",
      subject: "Reset your password",
      text: "plain body",
      html: "<p>html body</p>",
    });

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({
      from: FROM,
      to: "user@example.com",
      subject: "Reset your password",
      text: "plain body",
      html: "<p>html body</p>",
    });
  });

  it("resolves without throwing on a 2xx response", async () => {
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 202 }));
    const transport = new ResendTransport(API_KEY, FROM);
    await expect(
      transport.send({ to: "a@b.c", subject: "s", text: "t", html: "h" })
    ).resolves.toBeUndefined();
  });

  it("throws with status + response text on a non-2xx response", async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response("invalid api key", {
        status: 401,
        headers: { "Content-Type": "text/plain" },
      })
    );
    const transport = new ResendTransport(API_KEY, FROM);
    await expect(
      transport.send({ to: "a@b.c", subject: "s", text: "t", html: "h" })
    ).rejects.toThrow(/Resend request failed \(401\).*invalid api key/);
  });

  it("does not leak the outbound message body into the thrown error", async () => {
    // Guards the security-critical comment in resend-transport.ts:
    // "Never include the message body here — it carries the raw token."
    const rawToken = "super-secret-reset-token-abc123";
    fetchSpy.mockResolvedValueOnce(
      new Response("server error", { status: 500 })
    );
    const transport = new ResendTransport(API_KEY, FROM);
    await expect(
      transport.send({
        to: "user@example.com",
        subject: "Reset",
        text: `Reset link: https://example.com/reset?token=${rawToken}`,
        html: `<a href="https://example.com/reset?token=${rawToken}">reset</a>`,
      })
    ).rejects.toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining(rawToken),
      })
    );
  });

  describe("10 s bound on the Resend request", () => {
    const RAW_TOKEN = "super-secret-setup-token-xyz789";
    const SETUP_URL = `https://hotel.example/setup?token=${RAW_TOKEN}`;
    const message = {
      to: "user@example.com",
      subject: "Set up your account",
      text: `Set up: ${SETUP_URL}`,
      html: `<a href="${SETUP_URL}">set up</a>`,
    };
    const timeoutError = () =>
      new DOMException("The operation was aborted due to timeout", "TimeoutError");

    let timeoutSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      timeoutSpy = vi.spyOn(AbortSignal, "timeout");
    });

    afterEach(() => {
      timeoutSpy.mockRestore();
    });

    // Resolves with what send settled to, or "hung" if it is still pending
    // after a short real wait, so a missing bound fails an assertion instead of
    // hanging the run.
    const settle = (promise: Promise<unknown>) =>
      Promise.race([
        promise.then(
          () => "resolved" as const,
          (error: unknown) => error
        ),
        new Promise<"hung">((resolve) => setTimeout(() => resolve("hung"), 100)),
      ]);

    // Stands in for the 10 s timer, which fake timers cannot drive: the test
    // owns the signal and aborts it with the reason the platform would give.
    const useControllableTimeout = () => {
      const controller = new AbortController();
      timeoutSpy.mockReturnValue(controller.signal);
      return controller;
    };

    // Behaves like fetch: rejects with the signal's reason once it aborts.
    const fetchRejectingOnAbort = () =>
      fetchSpy.mockImplementation(
        (_url: unknown, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(init.signal?.reason)
            );
          })
      );

    it("AC4: passes an AbortSignal that is not yet aborted to fetch", async () => {
      let signal: AbortSignal | null | undefined;
      let abortedAtCall: boolean | undefined;
      fetchSpy.mockImplementation(async (_url: unknown, init?: RequestInit) => {
        signal = init?.signal;
        abortedAtCall = init?.signal?.aborted;
        return new Response(null, { status: 202 });
      });

      await new ResendTransport(API_KEY, FROM).send(message);

      expect(signal).toBeInstanceOf(AbortSignal);
      expect(abortedAtCall).toBe(false);
    });

    it("C4.2: bounds each send at 10 000 ms, with one timeout per send", async () => {
      fetchSpy.mockImplementation(
        async () => new Response(null, { status: 202 })
      );
      const transport = new ResendTransport(API_KEY, FROM);

      await transport.send(message);
      expect(timeoutSpy).toHaveBeenCalledTimes(1);
      expect(timeoutSpy).toHaveBeenLastCalledWith(10_000);

      await transport.send(message);
      expect(timeoutSpy).toHaveBeenCalledTimes(2);
      expect(timeoutSpy).toHaveBeenLastCalledWith(10_000);
    });

    it("C4.1: two sends on one instance get two distinct signals, neither aborted when send is called", async () => {
      const signals: AbortSignal[] = [];
      const abortedAtCall: boolean[] = [];
      fetchSpy.mockImplementation(async (_url: unknown, init?: RequestInit) => {
        signals.push(init?.signal as AbortSignal);
        abortedAtCall.push(init?.signal?.aborted ?? true);
        return new Response(null, { status: 202 });
      });
      const transport = new ResendTransport(API_KEY, FROM);

      await transport.send(message);
      await transport.send(message);

      expect(signals).toHaveLength(2);
      expect(signals[0]).toBeInstanceOf(AbortSignal);
      expect(signals[1]).toBeInstanceOf(AbortSignal);
      expect(signals[0]).not.toBe(signals[1]);
      expect(abortedAtCall).toEqual([false, false]);
    });

    it("AC4: rejects send with the timeout error when the request is aborted", async () => {
      const controller = useControllableTimeout();
      fetchRejectingOnAbort();

      const pending = new ResendTransport(API_KEY, FROM).send(message);
      const result = settle(pending);
      controller.abort(timeoutError());

      // The name survives, so a hang can be told apart from a Resend 403.
      expect(await result).toMatchObject({ name: "TimeoutError" });
    });

    it("C4.4: the abort's rejection carries no message body, token or setup URL in its message or stack", async () => {
      const controller = useControllableTimeout();
      fetchRejectingOnAbort();

      const pending = new ResendTransport(API_KEY, FROM).send(message);
      const result = settle(pending);
      controller.abort(timeoutError());

      const error = (await result) as Error;
      // Not instanceof Error: in jsdom a DOMException is from another realm.
      expect(error).toMatchObject({
        name: "TimeoutError",
        message: expect.any(String),
        stack: expect.any(String),
      });
      const surface = `${error.message}\n${error.stack ?? ""}`;
      expect(surface).not.toContain(RAW_TOKEN);
      expect(surface).not.toContain(SETUP_URL);
      expect(surface).not.toContain(message.text);
      expect(surface).not.toContain(message.html);
    });

    it("C4.3: the same bound covers reading a non-2xx body that never closes", async () => {
      const controller = useControllableTimeout();
      fetchSpy.mockImplementation(
        async (_url: unknown, init?: RequestInit) =>
          new Response(
            new ReadableStream({
              start(stream) {
                // Like fetch, the response body errors when the signal aborts.
                init?.signal?.addEventListener("abort", () =>
                  stream.error(init.signal?.reason)
                );
              },
            }),
            { status: 503 }
          )
      );

      const pending = new ResendTransport(API_KEY, FROM).send(message);
      const result = settle(pending);
      // Let send reach the body read before the bound fires.
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      controller.abort(timeoutError());

      expect(await result).toMatchObject({ name: "TimeoutError" });
    });

    it("C4.4: a non-2xx rejection still carries no message body, token or setup URL", async () => {
      fetchSpy.mockResolvedValueOnce(
        new Response("service unavailable", { status: 503 })
      );

      const error = await new ResendTransport(API_KEY, FROM)
        .send(message)
        .then(
          () => null,
          (e: Error) => e
        );

      expect(error).toBeInstanceOf(Error);
      const surface = `${error?.message}\n${error?.stack ?? ""}`;
      expect(surface).toContain("Resend request failed (503)");
      expect(surface).not.toContain(RAW_TOKEN);
      expect(surface).not.toContain(SETUP_URL);
    });
  });
});
