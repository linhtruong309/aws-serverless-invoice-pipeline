import { HeaderMap } from "@apollo/server";
import { S3Client } from "@aws-sdk/client-s3";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { REVIEWER_KEY_HEADER, isReviewer } from "./auth.js";
import { DynamoInvoiceRepository } from "./dynamoRepository.js";
import { s3PdfLinker } from "./pdfLinks.js";
import type { Context } from "./resolvers.js";
import { createServer } from "./server.js";

const tableName = process.env.TABLE_NAME;
if (!tableName) throw new Error("TABLE_NAME is not set");

// Created once per Lambda container and reused across requests
const repo = new DynamoInvoiceRepository(DynamoDBDocumentClient.from(new DynamoDBClient({})), tableName);
const pdfLink = s3PdfLinker(new S3Client({}));
const server = createServer();
server.startInBackgroundHandlingStartupErrorsByLoggingAndFailingAllRequests();

/** Pass an API Gateway HTTP API (payload 2.0) request to Apollo and return its response. */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> {
  const headers = new HeaderMap();
  for (const [name, value] of Object.entries(event.headers ?? {})) {
    if (value !== undefined) headers.set(name.toLowerCase(), value);
  }

  const raw = event.body && event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
  let body: unknown = raw;
  if (raw && headers.get("content-type")?.startsWith("application/json")) {
    try {
      body = JSON.parse(raw);
    } catch {
      return { statusCode: 400, headers: { "content-type": "text/plain" }, body: "Request body is not valid JSON" };
    }
  }

  const context: Context = {
    repo,
    pdfLink,
    canReview: isReviewer(headers.get(REVIEWER_KEY_HEADER), process.env.REVIEWER_KEY),
    now: () => new Date(),
  };

  const response = await server.executeHTTPGraphQLRequest({
    httpGraphQLRequest: { method: event.requestContext.http.method, headers, search: event.rawQueryString ?? "", body },
    context: async () => context,
  });

  let text = "";
  if (response.body.kind === "complete") {
    text = response.body.string;
  } else {
    for await (const chunk of response.body.asyncIterator) text += chunk;
  }
  return { statusCode: response.status ?? 200, headers: Object.fromEntries(response.headers), body: text };
}
