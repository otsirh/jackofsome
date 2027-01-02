// What the Mac's own viewer reads on a page, or draws as a PPM: pdfkit_page read|draw <file> <page> <dpi> <out.ppm>
import PDFKit
let a = CommandLine.arguments
guard let doc = PDFDocument(url: URL(fileURLWithPath: a[2])), let page = doc.page(at: Int(a[3])! - 1) else { print("NOT OPENED"); exit(0) }
if a[1] == "read" { print(page.string ?? ""); exit(0) }
let scale = CGFloat(Int(a[4])!) / 72, box = page.bounds(for: .cropBox), turned = page.rotation % 180 != 0
let w = Int(((turned ? box.height : box.width) * scale).rounded()), h = Int(((turned ? box.width : box.height) * scale).rounded())
var dots = [UInt8](repeating: 255, count: w * h * 4)
let context = CGContext(data: &dots, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
context.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1)); context.fill(CGRect(x: 0, y: 0, width: w, height: h)); context.scaleBy(x: scale, y: scale); page.draw(with: .cropBox, to: context)
var out = Data("P6\n\(w) \(h)\n255\n".utf8); out.reserveCapacity(w * h * 3 + 20); for i in 0..<(w * h) { out.append(contentsOf: dots[(4 * i)..<(4 * i + 3)]) }
try! out.write(to: URL(fileURLWithPath: a[5]))
