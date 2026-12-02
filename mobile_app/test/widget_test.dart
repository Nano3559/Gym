
import 'package:flutter_test/flutter_test.dart';

import 'package:mobile_app/main.dart';

void main() {
  testWidgets('La app carga y muestra la pantalla Home', (WidgetTester tester) async {
    await tester.pumpWidget(const IronForgeApp());

    
    expect(find.text('Home'), findsOneWidget);
    expect(find.text('Planes'), findsOneWidget);
    expect(find.text('Horarios'), findsOneWidget);
  });
}