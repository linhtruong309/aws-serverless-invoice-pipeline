/** DynamoDB repository and the Lambda handler, with the AWS SDK mocked (no AWS account needed). */
import { ConditionalCheckFailedException, DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { mockClient } from "aws-sdk-client-mock";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isReviewer } from "../src/auth.js";
import { DynamoInvoiceRepository } from "../src/dynamoRepository.js";
import { planApproval } from "../src/review.js";
import { LLM_READ, NOW, record } from "./helpers.js";

const ddb = mockClient(DynamoDBDocumentClient);
beforeEach(() => ddb.reset());
afterAll(() => ddb.restore());

const repo = () => new DynamoInvoiceRepository(DynamoDBDocumentClient.from(new DynamoDBClient({ region: "us-east-2" })), "invoices");

describe("DynamoInvoiceRepository", () => {
  it("scans every page and filters by status", async () => {
    ddb
      .on(ScanCommand)
      .resolvesOnce({ Items: [{ source_key: "a.pdf", status: "NEEDS_REVIEW" }], LastEvaluatedKey: { source_key: "a.pdf" } })
      .resolvesOnce({ Items: [{ source_key: "b.pdf", status: "NEEDS_REVIEW" }] });

    const items = await repo().list("NEEDS_REVIEW");

    expect(items.map((i) => i.source_key)).toEqual(["a.pdf", "b.pdf"]);
    const calls = ddb.commandCalls(ScanCommand);
    expect(calls[0]!.args[0].input).toMatchObject({ FilterExpression: "#status = :status", ExpressionAttributeValues: { ":status": "NEEDS_REVIEW" } });
    expect(calls[1]!.args[0].input.ExclusiveStartKey).toEqual({ source_key: "a.pdf" });
  });

  it("gets one item or null", async () => {
    ddb.on(GetCommand).resolves({});
    expect(await repo().get("missing.pdf")).toBeNull();
  });

  it("writes a review only if nobody changed the item first", async () => {
    const inv = record(LLM_READ);
    ddb.on(UpdateCommand).resolves({ Attributes: { ...inv, status: "PARSED", revision: 1 } });

    await repo().applyReview(LLM_READ, 0, planApproval(inv, null, NOW));

    const input = ddb.commandCalls(UpdateCommand)[0]!.args[0].input;
    expect(input.ConditionExpression).toBe(
      "attribute_exists(#source_key) AND #status = :needs_review AND (attribute_not_exists(#revision) OR #revision = :expected)",
    );
    expect(input.ExpressionAttributeValues).toMatchObject({ ":expected": 0, ":next": 1, ":parsed": "PARSED", ":no_issues": [] });
    expect(input.UpdateExpression).toContain("#review_history = list_append(if_not_exists(#review_history, :empty), :event)");
  });

  it("requires the exact revision after the first review", async () => {
    ddb.on(UpdateCommand).resolves({ Attributes: {} });
    const inv = { ...record(LLM_READ), revision: 2 };
    await repo().applyReview(LLM_READ, 2, planApproval(inv, null, NOW));
    expect(ddb.commandCalls(UpdateCommand)[0]!.args[0].input.ConditionExpression).toMatch(/AND #revision = :expected$/);
  });

  it("reports a failed condition as a CONFLICT", async () => {
    ddb.on(UpdateCommand).rejects(new ConditionalCheckFailedException({ message: "failed", $metadata: {} }));
    const inv = record(LLM_READ);
    await expect(repo().applyReview(LLM_READ, 0, planApproval(inv, null, NOW))).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("isReviewer", () => {
  it("accepts only the configured key", () => {
    expect(isReviewer("secret", "secret")).toBe(true);
    expect(isReviewer("Secret", "secret")).toBe(false);
    expect(isReviewer("secret-but-longer", "secret")).toBe(false);
    expect(isReviewer(undefined, "secret")).toBe(false);
    expect(isReviewer("anything", undefined)).toBe(false); // no key configured: nobody reviews
    expect(isReviewer("", "")).toBe(false);
  });
});

describe("Lambda handler", () => {
  function event(body: unknown, headers: Record<string, string> = {}): APIGatewayProxyEventV2 {
    return {
      version: "2.0",
      routeKey: "POST /graphql",
      rawPath: "/graphql",
      rawQueryString: "",
      headers: { "content-type": "application/json", ...headers },
      requestContext: { http: { method: "POST", path: "/graphql" } } as APIGatewayProxyEventV2["requestContext"],
      body: JSON.stringify(body),
      isBase64Encoded: false,
    };
  }

  async function loadHandler() {
    vi.stubEnv("TABLE_NAME", "invoices");
    vi.stubEnv("REVIEWER_KEY", "letmein");
    vi.stubEnv("AWS_REGION", "us-east-2");
    // Fake credentials: signing a PDF link needs some, but nothing is sent to AWS
    vi.stubEnv("AWS_ACCESS_KEY_ID", "AKIAEXAMPLE");
    vi.stubEnv("AWS_SECRET_ACCESS_KEY", "example");
    vi.resetModules();
    return (await import("../src/lambda.js")).handler;
  }

  it("answers GraphQL over API Gateway and reads the reviewer key header", async () => {
    ddb.on(GetCommand).resolves({ Item: record(LLM_READ) });
    const handler = await loadHandler();

    const anonymous = await handler(event({ query: "{ canReview }" }));
    expect(anonymous.statusCode).toBe(200);
    expect(JSON.parse(anonymous.body!)).toEqual({ data: { canReview: false } });

    const reviewer = await handler(event({ query: "{ canReview }" }, { "X-Reviewer-Key": "letmein" }));
    expect(JSON.parse(reviewer.body!)).toEqual({ data: { canReview: true } });

    const one = await handler(event({ query: `{ invoice(sourceKey: "${LLM_READ}") { status pdfUrl } }` }));
    const data = JSON.parse(one.body!).data.invoice;
    expect(data.status).toBe("NEEDS_REVIEW");
    expect(data.pdfUrl).toMatch(/^https:\/\/local-samples\.s3\.us-east-2\.amazonaws\.com\/invoice_07.*X-Amz-Expires=300/);
  });

  it("rejects a body that is not JSON", async () => {
    const handler = await loadHandler();
    const res = await handler({ ...event({}), body: "{not json" });
    expect(res.statusCode).toBe(400);
  });
});
