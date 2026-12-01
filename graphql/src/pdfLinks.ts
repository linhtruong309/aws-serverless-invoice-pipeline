import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { InvoiceRecord } from "./types.js";

/** Returns a link the browser can open to show the original PDF, or null if there is none. */
export type PdfLinker = (record: InvoiceRecord) => Promise<string | null>;

export const PDF_LINK_SECONDS = 300;

/** The bucket stays private: each link is signed for one object and expires after 5 minutes. */
export function s3PdfLinker(s3: S3Client): PdfLinker {
  return async (record) => {
    if (!record.bucket) return null;
    return getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: record.bucket,
        Key: record.source_key,
        // Show it in the page instead of downloading, whatever content type it was uploaded with
        ResponseContentType: "application/pdf",
        ResponseContentDisposition: "inline",
      }),
      { expiresIn: PDF_LINK_SECONDS },
    );
  };
}
