// Test inputs built in code, so there are no binary fixtures and no real person's data.

/** A small, valid one-page text PDF. */
export function makePdf(lines) {
  const escape = (s) => s.replace(/([\\()])/g, "\\$1");
  const content = lines.map((line, i) => `BT /F1 ${i === 0 ? 18 : 11} Tf 50 ${780 - i * 22} Td (${escape(line)}) Tj ET`).join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

export const RESUME_PDF = makePdf([
  "Test Candidate",
  "test.candidate@example.com",
  "SKILLS",
  "Python, FastAPI, PostgreSQL, Docker, Git, React",
  "EXPERIENCE",
  "Backend Developer Intern, Acme Inc.  Jan 2025 - Jun 2025",
  "Built REST APIs in Python and deployed them with Docker.",
  "EDUCATION",
  "B.Tech in Computer Science, Test University  2022 - 2026",
  "PROJECTS",
  "URL shortener: FastAPI and PostgreSQL service deployed with Docker.",
]);

export const PARSED_RESUME = {
  name: "Test Candidate",
  skills: ["Python", "FastAPI", "PostgreSQL", "Docker", "Git", "REST APIs"],
  education: [{ institution: "Test University", degree: "B.Tech", field: "Computer Science" }],
  experience: [{ title: "Backend Developer Intern", company: "Acme", description: "Built REST APIs in Python." }],
  projects: [{ name: "URL shortener", description: "FastAPI and PostgreSQL service deployed with Docker." }],
};

export const FAKE_ID = "000000000000000000000000";
