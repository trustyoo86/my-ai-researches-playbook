// 빌드 스크립트: 타입 정의를 읽어 API 클라이언트를 생성한다 (샘플)
import * as ts from "typescript";
const program = ts.createProgram(["src/api.ts"], {});
console.log(program.getSourceFiles().length);
