// What PDFKit (Preview, Safari) draws and reads on a page of one file and on a page of another: pdfkit_pair <file> <password> <page> <file> <page> <1 to draw>
import Foundation
import PDFKit
let a = CommandLine.arguments
struct Look { var text: String; var width: Int; var height: Int; var dots: [UInt8] }
func look(_ path: String, _ password: String, _ number: Int) -> Look? {
  guard let doc = PDFDocument(url: URL(fileURLWithPath: path)) else { return nil }
  if doc.isLocked { _ = doc.unlock(withPassword: password) }
  guard let page = doc.page(at: number - 1) else { return nil }
  let text = page.string ?? ""
  if a[6] != "1" { return Look(text: text, width: 0, height: 0, dots: []) }
  let box = page.bounds(for: .cropBox); let turned = page.rotation % 180 != 0; let s: CGFloat = 60 / 72
  let w = max(1, Int(((turned ? box.height : box.width) * s).rounded())), h = max(1, Int(((turned ? box.width : box.height) * s).rounded())); if w * h > 20_000_000 { return Look(text: text, width: w, height: h, dots: []) }
  var dots = [UInt8](repeating: 255, count: w * h * 4)
  dots.withUnsafeMutableBytes { raw in
    let context = CGContext(data: raw.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
    context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1)); context.fill(CGRect(x: 0, y: 0, width: w, height: h)); context.scaleBy(x: s, y: s); page.draw(with: .cropBox, to: context)
  }
  return Look(text: text, width: w, height: h, dots: dots)
}
let was = look(a[1], a[2], Int(a[3])!), now = look(a[4], "", Int(a[5])!)
var said: [String: Any] = [:]; if let was { said["a"] = was.text } else { said["before"] = "not opened" }; if let now { said["b"] = now.text } else { said["after"] = "not opened" }
if a[6] == "1", let was, let now {
  if was.width != now.width || was.height != now.height { said["draw"] = "\(was.width)x\(was.height), then \(now.width)x\(now.height)" } else {
    var count = 0, x0 = was.width, y0 = was.height, x1 = 0, y1 = 0
    for i in stride(from: 0, to: min(was.dots.count, now.dots.count), by: 4) {
      let d = abs(Int(was.dots[i]) - Int(now.dots[i])) + abs(Int(was.dots[i + 1]) - Int(now.dots[i + 1])) + abs(Int(was.dots[i + 2]) - Int(now.dots[i + 2]))
      if d > 120 { count += 1; let x = (i / 4) % was.width, y = (i / 4) / was.width; x0 = min(x0, x); y0 = min(y0, y); x1 = max(x1, x); y1 = max(y1, y) }
    }
    said["draw"] = count > 12 ? "\(count) of \(was.width)x\(was.height) at \(x0),\(y0)-\(x1),\(y1)" : ""
  }
}
print(String(data: try! JSONSerialization.data(withJSONObject: said), encoding: .utf8)!)
