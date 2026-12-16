require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'RNWebApp'
  s.version = package['version']
  s.summary = package['description']
  s.homepage = package['homepage']
  s.license = { :type => package['license'], :file => 'LICENSE' }
  s.author = package['author']
  s.source = { :git => 'https://github.com/jingjing2222/react-native-webapp.git', :tag => "v#{s.version}" }
  s.platform = :ios, '15.1'
  s.source_files = 'ios/**/*.{h,m,mm}'
  s.private_header_files = 'ios/RNWAPreloader+Internal.h'
  s.frameworks = 'WebKit', 'Security'
  install_modules_dependencies(s)
end
